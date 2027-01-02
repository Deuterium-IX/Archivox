package cc.deuterium.archivox;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import net.minecraft.core.BlockPos;
import net.minecraft.core.particles.BlockParticleOption;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtUtils;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.block.LanternBlock;
import net.minecraft.world.level.block.LeavesBlock;
import net.minecraft.world.level.block.state.BlockState;

/** Tick-driven visual previews. Only Edit commits real blocks, with a fresh CAS on arrival. */
final class ConstructionAnimation {
    private static final int MAX_DISPLAYS = 96;
    private final ServerLevel level;
    private final String mode;
    private final int rate, duration, stride;
    private final List<Flight> flights = new ArrayList<>();
    private int tick, lastSound = -10, lastDust = -10;

    ConstructionAnimation(ServerLevel level, String mode, int total, int limit) {
        this.level = level;
        this.mode = mode;
        int base = switch (mode) {
            case "fast" -> limit;
            case "dynamic" -> 12;
            case "cinematic" -> 4;
            default -> throw new IllegalArgumentException("Expected fast, dynamic or cinematic animation");
        };
        // Reserve time for validation, network delay and rollback under the 90 s edit deadline.
        rate = Math.min(limit, Math.max(base, (total + 799) / 800));
        duration = mode.equals("fast") ? 0 : mode.equals("dynamic") ? 8 : 16;
        stride = Math.max(1, (rate * duration + MAX_DISPLAYS - 1) / MAX_DISPLAYS);
    }

    String mode() { return mode; }

    static void stage(List<Edit.Change> changes, boolean undo) {
        // Stable ordering within each course preserves the designer's traversal.
        changes.sort(Comparator.<Edit.Change>comparingInt(change -> {
            BlockState state = undo ? change.before() : change.after();
            if (state.getBlock() instanceof LanternBlock) return 2;
            if (state.getBlock() instanceof LeavesBlock || state.getLightEmission() > 0) return 1;
            return 0;
        }).thenComparingInt(change -> change.pos().getY()));
    }

    // Vanilla tracking and interpolation, but never save a transient display to a chunk.
    private static final class Preview extends Display.BlockDisplay {
        Preview(ServerLevel level, BlockState state) {
            super(EntityType.BLOCK_DISPLAY, level);
            CompoundTag tag = new CompoundTag();
            tag.put("block_state", NbtUtils.writeBlockState(state));
            tag.putInt("teleport_duration", 1);
            readAdditionalSaveData(tag);
        }
        @Override public boolean shouldBeSaved() { return false; }
    }

    private record Flight(Preview block, BlockPos pos, int start, boolean rising, double height) {
        void move(double t) {
            // Smooth start and soft landing. Undo follows the same path in reverse.
            double f = t * t * (3 - 2 * t);
            block.setPos(pos.getX(), pos.getY() + height * (rising ? f : 1 - f), pos.getZ());
            block.hasImpulse = true;
        }
    }

    private void launch(BlockPos pos, BlockState state, boolean rising) {
        if (state.isAir() || flights.size() >= MAX_DISPLAYS || !level.hasChunkAt(pos)) return;
        if (level.players().stream().noneMatch(p -> p.distanceToSqr(pos.getCenter()) <= 96 * 96)) return;
        int rise = duration == 16 ? 7 : 4;
        // Avoid flying through a ceiling when furnishing an existing room.
        for (int i = 1; i <= rise; i++) {
            if (!level.isEmptyBlock(pos.above(i))) { rise = i - 1; break; }
        }
        if (rise == 0) return;
        var flight = new Flight(new Preview(level, state), pos, tick, rising, rise);
        flight.move(0);
        if (level.addFreshEntity(flight.block())) flights.add(flight);
    }

    int advance(int applied, List<Edit.Change> changes, boolean undo) {
        if (duration == 0) return Math.min(applied + rate, changes.size());
        tick++;
        flights.removeIf(flight -> {
            int age = tick - flight.start();
            if (age >= duration || flight.block().isRemoved()) {
                flight.block().discard();
                return true;
            }
            flight.move((double)age / duration);
            return false;
        });
        if (undo) return Math.min(applied + rate, changes.size());
        // Launch the next batch while earlier batches are still in flight.
        int first = (tick - 1) * rate;
        for (int i = first; i < Math.min(first + rate, changes.size()); i++) {
            if (i % stride == 0) launch(changes.get(i).pos(), changes.get(i).after(), false);
        }
        return tick <= duration ? applied : Math.min(applied + rate, changes.size());
    }

    void committed(Edit.Change change, boolean undo, int index) {
        if (duration == 0) return;
        boolean rising = undo || change.after().isAir();
        BlockState state = rising ? change.before() : change.after();
        if (state.isAir()) return;
        BlockPos pos = change.pos();
        if (rising && index % stride == 0) launch(pos, state, true);
        if (tick - lastDust >= 2) {
            level.sendParticles(new BlockParticleOption(ParticleTypes.BLOCK, state),
                    pos.getX() + .5, pos.getY() + .8, pos.getZ() + .5, 4, .35, .12, .35, .03);
            lastDust = tick;
        }
        if (tick - lastSound >= 4) {
            var sound = state.getSoundType();
            level.playSound(null, pos, rising ? sound.getBreakSound() : sound.getPlaceSound(),
                    SoundSource.BLOCKS, .55f, .94f + .04f * (tick % 5));
            lastSound = tick;
        }
    }

    boolean finished() { return flights.isEmpty(); }

    void clear() {
        for (var flight : flights) flight.block().discard();
        flights.clear();
    }
}
