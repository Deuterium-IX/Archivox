package cc.deuterium.archivox.animation;

import cc.deuterium.archivox.fx.ConstructionBatch;
import cc.deuterium.archivox.fx.ConstructionBatch.Entry;
import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.logging.LogUtils;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.commands.Commands;
import net.minecraft.core.BlockPos;
import net.minecraft.core.particles.BlockParticleOption;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.network.chat.Component;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.level.block.RenderShape;
import net.minecraft.world.phys.AABB;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.config.ModConfig;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.RegisterClientCommandsEvent;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import net.neoforged.neoforge.client.model.data.ModelData;
import net.neoforged.neoforge.common.ModConfigSpec;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;
import org.slf4j.Logger;

/** Visual projections only. No entities, block changes, or network replies. */
@Mod(value="archivox_animation", dist=Dist.CLIENT)
public final class AnimationMod {
    private static final Logger LOG = LogUtils.getLogger();
    private static final boolean TEST = "1".equals(System.getenv("ARCHIVOX_CAMERA"));
    private final ModConfigSpec.BooleanValue enabled;
    private final KeyMapping toggle = new KeyMapping("key.archivox_animation.toggle",
            InputConstants.UNKNOWN.getValue(), "key.categories.misc");
    private final Map<BlockPos, Flight> flights = new HashMap<>();
    private ClientLevel level;
    private int tick, lastSound = -10, lastDust = -10;
    private int batches, fall, rise, land, cleared, drawn;
    private boolean warned;

    private record Flight(UUID job, Entry entry, boolean rising, int start, int duration) {
        double offset(double age) {
            double t = Math.clamp(age / duration, 0.0, 1.0);
            double eased = t * t * (3.0 - 2.0 * t);
            return (rising ? eased : 1.0 - eased) * entry.height();
        }
    }

    public AnimationMod(IEventBus bus, ModContainer container) {
        var builder = new ModConfigSpec.Builder();
        enabled = builder.comment("Local construction effects. Does not affect building or other players.")
                .define("enabled", true);
        container.registerConfig(ModConfig.Type.CLIENT, builder.build());
        bus.addListener(this::register);
        bus.addListener(this::keys);
        NeoForge.EVENT_BUS.addListener(this::commands);
        NeoForge.EVENT_BUS.addListener(this::tick);
        NeoForge.EVENT_BUS.addListener(this::render);
    }

    private void register(RegisterPayloadHandlersEvent event) {
        ConstructionBatch.register(event, this::receive);
    }

    private void keys(RegisterKeyMappingsEvent event) {
        event.register(toggle);
    }

    private void commands(RegisterClientCommandsEvent event) {
        event.getDispatcher().register(Commands.literal("axanim")
                .executes(ctx -> status())
                .then(Commands.literal("on").executes(ctx -> setEnabled(true, false)))
                .then(Commands.literal("off").executes(ctx -> setEnabled(false, false)))
                .then(Commands.literal("status").executes(ctx -> status())));
    }

    private int status() {
        var player = Minecraft.getInstance().player;
        if (player == null) return 0;
        player.displayClientMessage(Component.translatable(enabled.getAsBoolean()
                ? "archivox_animation.status.on" : "archivox_animation.status.off"), false);
        return 1;
    }

    private int setEnabled(boolean on, boolean actionBar) {
        var player = Minecraft.getInstance().player;
        if (player == null) return 0;
        if (enabled.getAsBoolean() != on) {
            enabled.set(on);
            enabled.save();
        }
        if (!on) flights.clear();
        player.displayClientMessage(Component.translatable(on ? "archivox_animation.on" : "archivox_animation.off"), actionBar);
        if (TEST) LOG.info("Archivox FX local setting enabled={}", on);
        return 1;
    }

    private void switchWorld(ClientLevel current) {
        if (level == current) return;
        flights.clear();
        level = current;
        if (TEST && level != null) LOG.info("Archivox FX connected enabled={}", enabled.getAsBoolean());
    }

    private void tick(ClientTickEvent.Post event) {
        var mc = Minecraft.getInstance();
        switchWorld(mc.level);
        while (toggle.consumeClick()) setEnabled(!enabled.getAsBoolean(), true);
        tick++;
        if (!flights.isEmpty()) {
            if (!enabled.getAsBoolean()) flights.clear();
            else flights.values().removeIf(f -> tick - f.start >= f.duration || !level.hasChunkAt(f.entry.pos()));
        }
        if (TEST && tick % 20 == 0 && (batches > 0 || drawn > 0)) {
            LOG.info("Archivox FX enabled={} batches={} fall={} rise={} land={} clear={} rendered={} active={} fps={}",
                    enabled.getAsBoolean(), batches, fall, rise, land, cleared, drawn, flights.size(), mc.getFps());
            batches = fall = rise = land = cleared = drawn = 0;
        }
    }

    private static int budget(int fps) {
        if (fps < 20) return 12;
        if (fps < 35) return 32;
        if (fps < 55) return 64;
        return 128;
    }

    private void receive(ConstructionBatch batch) {
        var mc = Minecraft.getInstance();
        switchWorld(mc.level);
        if (level == null || mc.player == null || !level.dimension().location().equals(batch.dimension())) return;
        int action = batch.action();
        if (TEST) {
            batches++;
            switch (action) {
                case ConstructionBatch.FALL -> fall += batch.entries().size();
                case ConstructionBatch.RISE -> rise += batch.entries().size();
                case ConstructionBatch.LAND -> land += batch.entries().size();
                case ConstructionBatch.CLEAR -> cleared++;
            }
        }
        if (!enabled.getAsBoolean()) return;
        if (action == ConstructionBatch.CLEAR) {
            flights.values().removeIf(f -> f.job.equals(batch.job()));
            return;
        }
        int limit = budget(mc.getFps());
        var camera = mc.gameRenderer.getMainCamera().getPosition();
        for (Entry e : batch.entries()) {
            var pos = e.pos();
            if (action == ConstructionBatch.LAND) {
                Flight f = flights.get(pos);
                if (f != null && !f.rising && f.job.equals(batch.job())) flights.remove(pos);
            }
            double distance = camera.distanceToSqr(pos.getCenter());
            if (distance > 96 * 96 || !level.hasChunkAt(pos)) continue;
            boolean rising = action == ConstructionBatch.RISE;
            if (action != ConstructionBatch.FALL) impact(e, rising, distance, limit);
            if (action == ConstructionBatch.LAND || e.state().getRenderShape() != RenderShape.MODEL) continue;
            // Reserve most slots for nearby flights on low-end clients.
            int cap = distance < 32 * 32 ? limit : distance < 64 * 64 ? limit / 2 : limit / 4;
            if (flights.size() < cap) flights.put(pos, new Flight(batch.job(), e, rising, tick, batch.duration()));
        }
    }

    private void impact(Entry e, boolean rising, double distance, int limit) {
        if (distance > 32 * 32) return;
        var center = e.pos().getCenter();
        if (tick - lastSound >= 4) {
            var sound = e.state().getSoundType();
            level.playLocalSound(center.x, center.y, center.z,
                    rising ? sound.getBreakSound() : sound.getPlaceSound(),
                    SoundSource.BLOCKS, .55f, .94f + .04f * (tick % 5), false);
            lastSound = tick;
        }
        if (limit < 32 || tick - lastDust < 2) return;
        lastDust = tick;
        var dust = new BlockParticleOption(ParticleTypes.BLOCK, e.state());
        for (int i = 0; i < (limit >= 64 ? 4 : 2); i++) {
            level.addParticle(dust, center.x + (level.random.nextDouble() - .5) * .8, center.y + .46,
                    center.z + (level.random.nextDouble() - .5) * .8, 0, .04, 0);
        }
    }

    private void render(RenderLevelStageEvent event) {
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_ENTITIES || flights.isEmpty()) return;
        var mc = Minecraft.getInstance();
        if (level == null || level != mc.level || !enabled.getAsBoolean()) return;
        var camera = event.getCamera().getPosition();
        var pose = event.getPoseStack();
        var buffers = mc.renderBuffers().bufferSource();
        var renderer = mc.getBlockRenderer();
        float partial = event.getPartialTick().getGameTimeDeltaPartialTick(false);
        var iter = flights.values().iterator();
        while (iter.hasNext()) {
            Flight f = iter.next();
            BlockPos pos = f.entry.pos();
            if (camera.distanceToSqr(pos.getCenter()) > 96 * 96) continue;
            double dy = f.offset((tick - f.start) + partial);
            if (!event.getFrustum().isVisible(new AABB(pos).move(0, dy, 0))) continue;
            pose.pushPose();
            try {
                pose.translate(pos.getX() - camera.x, pos.getY() + dy - camera.y, pos.getZ() - camera.z);
                int light = LevelRenderer.getLightColor(level, f.entry.state(), pos.above((int)Math.round(dy)));
                renderer.renderSingleBlock(f.entry.state(), pose, buffers, light,
                        OverlayTexture.NO_OVERLAY, ModelData.EMPTY, null);
                if (TEST) drawn++;
            } catch (RuntimeException ex) {
                iter.remove();
                if (!warned) LOG.warn("Archivox FX skipped an unsupported preview model {}", f.entry.state(), ex);
                warned = true;
            } finally {
                pose.popPose();
            }
        }
    }
}
