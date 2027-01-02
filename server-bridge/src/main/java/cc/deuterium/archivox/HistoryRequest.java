package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import java.io.IOException;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;

/** The Web surface accepts recorded transitions only, never a caller's block list. */
final class HistoryRequest {
    static final Set<String> ROUTES = Set.of("/map/history","/map/compare","/map/undo","/map/redo");
    private final Path world;
    private final String snapshot;
    private final String actor;
    private final String action;

    HistoryRequest(MinecraftServer server, UUID uuid, String snapshot, String action) throws IOException {
        this.world = server.getWorldPath(LevelResource.ROOT);
        this.snapshot = snapshot;
        this.action = action;
        var item = SharedSelections.get(world,snapshot);
        String dimension = (String)item.get("dimension");
        for (String end : new String[]{"min","max"}) {
            int[] p = (int[])item.get(end);
            RegionLocks.requireHeld(uuid,dimension,new net.minecraft.core.BlockPos(p[0],p[1],p[2]),snapshot);
        }
        var player = server.getPlayerList().getPlayer(uuid);
        actor = player != null ? player.getGameProfile().getName() : server.getProfileCache() == null ? uuid.toString()
                : server.getProfileCache().get(uuid).map(p->p.getName()).orElse(uuid.toString());
    }

    static MapAccess.Storage read(MinecraftServer server, String path, JsonObject body) {
        Path world = server.getWorldPath(LevelResource.ROOT);
        String snapshot = UUID.fromString(body.get("id").getAsString()).toString();
        return () -> {
            SharedSelections.get(world,snapshot);
            Map<String,Object> state = SelectionHistory.list(world,snapshot);
            if (path.equals("/map/history")) return state;
            if (!state.get("revision").equals(body.get("revision").getAsString()))
                throw new IllegalArgumentException("History version changed");
            return SelectionHistory.diff(world,snapshot,body.get("from").getAsBigDecimal().intValueExact(),
                    body.get("to").getAsBigDecimal().intValueExact());
        };
    }

    Edit replay(MinecraftServer server, UUID uuid, JsonObject body) throws IOException {
        if (!body.keySet().equals(Set.of("id","revision","animation"))) throw new IllegalArgumentException("Invalid history fields");
        JsonObject plan = SelectionHistory.prepare(world,snapshot,uuid,action,body.get("revision").getAsString());
        plan.addProperty("animation",body.get("animation").getAsString());
        return new Edit(server,plan,action.equals("undo")?"/undo":"/build",uuid,snapshot);
    }

    void verifyUndo(String id) throws IOException {
        SelectionHistory.verifyUndo(world,snapshot,id);
    }

    Object commit(Edit edit,Object receipt) {
        try {
            SelectionHistory.committed(world,snapshot,actor,action,edit.historyId(),edit.historyPlan(),edit.animation());
            return receipt;
        } catch (Exception ex) {
            // The edit journal is already committed. Do not invoke the rollback path or retry writes.
            ArchivoxBridge.LOG.error("Edit {} committed but selection history failed",edit.historyId(),ex);
            return Map.of("id",edit.historyId(),"historyError",true,"count",edit.historyPlan().getAsJsonArray("changes").size());
        }
    }
}
