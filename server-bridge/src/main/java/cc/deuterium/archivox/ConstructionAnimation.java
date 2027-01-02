package cc.deuterium.archivox;

import cc.deuterium.archivox.fx.ConstructionBatch;
import cc.deuterium.archivox.fx.ConstructionBatch.Entry;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.block.LanternBlock;
import net.minecraft.world.level.block.LeavesBlock;
import net.minecraft.world.level.block.state.BlockState;

/** Server sends sparse preview and commit events only. No entity lifecycle or per-frame updates. */
final class ConstructionAnimation {
    private final ServerLevel level;
    private final UUID job;
    private final String mode;
    private final ConstructionPace pace;
    private final List<ServerPlayer> viewers = new ArrayList<>();
    private int first, packets, entries;
    private boolean failed;

    ConstructionAnimation(ServerLevel level, UUID job, String mode, int total, int limit) {
        this.level = level;
        this.job = job;
        this.mode = mode;
        pace = new ConstructionPace(mode, total, limit);
    }

    String mode() { return mode; }
    String status() { return pace.status(); }
    String stats() {
        return "FX packets=" + packets + " entries=" + entries + " throttledTicks=" + pace.limitedTicks
                + " heldTicks=" + pace.heldTicks;
    }

    static void stage(List<Edit.Change> changes, boolean undo) {
        // Stable ordering within each course preserves the designer's traversal.
        changes.sort(Comparator.<Edit.Change>comparingInt(change -> {
            BlockState state = undo ? change.before() : change.after();
            if (state.getBlock() instanceof LanternBlock) return 2;
            if (state.getBlock() instanceof LeavesBlock || state.getLightEmission() > 0) return 1;
            return 0;
        }).thenComparingInt(change -> change.pos().getY()));
    }

    int advance(int applied, List<Edit.Change> changes, boolean undo) {
        first = applied;
        boolean wasHeld = pace.paused();
        int end = pace.advance(applied, changes.size(), undo, level.getServer().getAverageTickTimeNanos());
        if (pace.duration == 0 || failed) return end;
        if (pace.paused()) {
            if (!wasHeld) clear();
            return end;
        }
        viewers.clear();
        for (ServerPlayer p : level.players()) {
            if (p.connection != null && p.connection.hasChannel(ConstructionBatch.TYPE)) viewers.add(p);
        }
        if (!undo) emit(changes, pace.from, pace.scheduled, false, true);
        return end;
    }

    void committed(List<Edit.Change> changes, boolean undo, int applied) {
        if (pace.duration != 0 && !failed) emit(changes, first, applied, undo, false);
        first = applied;
    }

    // Preserve low ceilings without loading chunks. The client interpolates the entire flight.
    private int height(BlockPos pos) {
        int max = pace.duration == 16 ? 7 : 4;
        int n = 0;
        while (n < max && level.isEmptyBlock(pos.above(n + 1))) n++;
        return n;
    }

    private void emit(List<Edit.Change> changes, int start, int end, boolean undo, boolean preview) {
        if (viewers.isEmpty() || end <= start) return;
        try {
            List<Entry> drops = new ArrayList<>(), lifts = new ArrayList<>();
            for (int i = start; i < end; i++) {
                if (i % pace.stride != 0) continue;
                var change = changes.get(i);
                boolean rising = undo || change.after().isAir();
                if (rising && preview) continue;
                var state = rising ? change.before() : change.after();
                var pos = change.pos();
                if (state.isAir() || !level.hasChunkAt(pos)) continue;
                if (viewers.stream().noneMatch(p -> near(p, pos))) continue;
                int height = rising || preview ? height(pos) : 0;
                if ((rising || preview) && height == 0) continue;
                (rising ? lifts : drops).add(new Entry(pos, state, height));
            }
            send(preview ? ConstructionBatch.FALL : ConstructionBatch.LAND, drops);
            send(ConstructionBatch.RISE, lifts);
        } catch (RuntimeException ex) {
            // Effects are best effort. Never roll back a valid edit on a transient viewer failure.
            disable(ex);
        }
    }

    private static boolean near(ServerPlayer player, BlockPos pos) {
        return player.distanceToSqr(pos.getX() + .5, pos.getY() + .5, pos.getZ() + .5) <= 96 * 96;
    }

    private void send(int action, List<Entry> group) {
        if (group.isEmpty()) return;
        for (ServerPlayer player : viewers) {
            var visible = group.stream().filter(e -> near(player, e.pos())).toList();
            for (int from = 0; from < visible.size(); from += ConstructionBatch.MAX_ENTRIES) {
                var part = visible.subList(from, Math.min(visible.size(), from + ConstructionBatch.MAX_ENTRIES));
                player.connection.send(new ConstructionBatch(level.dimension().location(), job, action, pace.duration, part));
                packets++;
                entries += part.size();
            }
        }
    }

    private void disable(RuntimeException ex) {
        failed = true;
        viewers.clear();
        ArchivoxBridge.LOG.warn("Archivox disabled effects for {}", job, ex);
    }

    void clear() {
        pace.reset(first);
        if (packets == 0 || pace.duration == 0 || failed) return;
        var cancel = new ConstructionBatch(level.dimension().location(), job, ConstructionBatch.CLEAR, pace.duration, List.of());
        try {
            for (ServerPlayer player : viewers) {
                if (!player.isRemoved() && player.level() == level) player.connection.send(cancel);
            }
        } catch (RuntimeException ex) {
            disable(ex);
        }
        viewers.clear();
    }
}
