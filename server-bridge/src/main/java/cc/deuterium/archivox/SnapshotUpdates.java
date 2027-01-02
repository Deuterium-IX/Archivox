package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;

// Only successful edits enqueue work. World reads stay on the tick thread;
// compression and index publication run off-thread, one snapshot at a time.
final class SnapshotUpdates {
    private final LinkedHashSet<String> pending = new LinkedHashSet<>();
    private String current;
    private Region.Scan scan;
    private JsonObject request;
    private CompletableFuture<?> writing;
    private final LinkedHashSet<String> unloaded = new LinkedHashSet<>();
    private long retryAt;

    void committed(MinecraftServer server, Edit edit) {
        try {
            for (var row : SharedSelections.list(server.getWorldPath(LevelResource.ROOT))) {
                if (edit.touches(row)) pending.add((String)row.get("id"));
            }
        } catch (Exception ex) {
            ArchivoxBridge.LOG.warn("Build committed but could not enumerate shared snapshots", ex);
        }
    }

    void tick(MinecraftServer server, boolean editing) {
        if (editing) {
            // An in-flight scan must not capture a partial build or rollback.
            if (current != null) pending.add(current);
            current = null;
            scan = null;
            return;
        }
        if (writing != null && !writing.isDone()) return;
        if (!unloaded.isEmpty() && server.getTickCount() >= retryAt) {
            pending.addAll(unloaded);
            unloaded.clear();
        }
        if (current == null && pending.isEmpty()) return;
        Path world = server.getWorldPath(LevelResource.ROOT);
        try {
            if (current == null) {
                current = pending.removeFirst();
                unloaded.remove(current);
                Map<String,Object> row = SharedSelections.get(world, current);
                request = new JsonObject();
                request.addProperty("id", current);
                request.addProperty("version", (String)row.get("version"));
                scan = new Region.Scan(Region.parse(server, ArchivoxBridge.JSON.toJsonTree(row).getAsJsonObject()), false);
            }
            Object result = scan.advance();
            if (result == null) return;
            List<?> blocks = (List<?>) ((Map<?,?>)result).get("blocks");
            JsonObject target = request;
            writing = CompletableFuture.runAsync(() -> {
                try {
                    SharedSelections.refresh(world, target, blocks);
                    ArchivoxBridge.LOG.info("Refreshed shared snapshot {} after edit", target.get("id"));
                } catch (Exception ex) {
                    ArchivoxBridge.LOG.warn("Snapshot refresh skipped after edit: {}", ex.getMessage());
                }
            });
        } catch (Exception ex) {
            String reason = String.valueOf(ex.getMessage());
            if (reason.contains("not loaded") || reason.contains("unloaded")) {
                if (unloaded.isEmpty()) retryAt = server.getTickCount() + 200;
                unloaded.add(current);
            } else ArchivoxBridge.LOG.warn("Snapshot {} unavailable after edit: {}", current, reason);
        }
        current = null;
        scan = null;
    }
}
