package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

final class Players {
    private static final String WE = "com.sk89q.worldedit.";

    static Object inspect(MinecraftServer server, JsonObject request, boolean selection) {
        var online = server.getPlayerList();
        ServerPlayer player;
        if (request.has("player")) {
            player = online.getPlayerByName(request.get("player").getAsString());
        } else {
            if (online.getPlayers().size() != 1) {
                throw new IllegalArgumentException("Specify an online player");
            }
            player = online.getPlayers().getFirst();
        }
        if (player == null) throw new IllegalArgumentException("Player is offline");
        String dimension = player.level().dimension().location().toString();
        BlockPos pos = player.blockPosition();
        if (!selection) {
            return Map.of("player", player.getGameProfile().getName(), "dimension", dimension,
                    "position", new int[] {pos.getX(), pos.getY(), pos.getZ()},
                    "facing", player.getDirection().getName(), "yaw", player.getYRot(), "pitch", player.getXRot());
        }
        if (!Wishes.allowed(player.createCommandSourceStack())) {
            throw new IllegalArgumentException("WorldEdit selection requires an online operator");
        }
        return selection(player);
    }

    // Caller supplies the authenticated player, never an untrusted player name.
    static Map<String, Object> selection(ServerPlayer player) {
        String dimension = player.level().dimension().location().toString();
        try {
            // Resolve against the current player world, never a stale selection from another dimension.
            Object actor = Class.forName(WE + "neoforge.NeoForgeAdapter")
                    .getMethod("adaptPlayer", ServerPlayer.class).invoke(null, player);
            Object world = actor.getClass().getMethod("getWorld").invoke(actor);
            Object we = Class.forName(WE + "WorldEdit").getMethod("getInstance").invoke(null);
            Object sessions = we.getClass().getMethod("getSessionManager").invoke(we);
            Object session = sessions.getClass().getMethod("get", Class.forName(WE + "session.SessionOwner"))
                    .invoke(sessions, actor);
            Object region = session.getClass().getMethod("getSelection", Class.forName(WE + "world.World"))
                    .invoke(session, world);
            if (!Class.forName(WE + "regions.CuboidRegion").isInstance(region)) {
                throw new IllegalArgumentException("Only cuboid WorldEdit selections are supported");
            }
            return Map.of("dimension", dimension, "min", point(region, "getMinimumPoint"),
                    "max", point(region, "getMaximumPoint"));
        } catch (ReflectiveOperationException | LinkageError ex) {
            throw new IllegalArgumentException("Install WorldEdit 7.3.x and select both cuboid corners in this dimension");
        }
    }

    private static int[] point(Object region, String getter) throws ReflectiveOperationException {
        Object point = region.getClass().getMethod(getter).invoke(region);
        return new int[] {(int) point.getClass().getMethod("getBlockX").invoke(point),
                (int) point.getClass().getMethod("getBlockY").invoke(point),
                (int) point.getClass().getMethod("getBlockZ").invoke(point)};
    }
}
