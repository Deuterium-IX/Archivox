package cc.deuterium.archivox;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.*;
import net.minecraft.core.BlockPos;

/**
 * The cursor counts currently applied journals. A version is the sum of its
 * recorded changes, not a live world dump. The first expected state at each
 * touched coordinate supplies that coordinate's baseline.
 */
final class SelectionHistory {
    private SelectionHistory() {}
    private static final Gson JSON = new Gson();
    private static final String EMPTY = new UUID(0, 0).toString();

    private record Entry(String receipt, String title, String actor, String createdAt, int count, String animation) {}
    private record Index(String scope, String revision, int cursor, List<Entry> entries) {}

    private static void require(boolean ok, String message) {
        if (!ok) throw new IllegalArgumentException("History " + message);
    }

    private static String id(String value) {
        require(value != null && value.length() == 36 && UUID.fromString(value).toString().equals(value), "invalid id");
        return value;
    }

    private static Path directory(Path world) {
        Path dir = world.resolve("archivox-history");
        require(!Files.isSymbolicLink(dir), "invalid directory");
        return dir;
    }

    private static Path indexFile(Path world, String snapshot) {
        return directory(world).resolve("selection-" + id(snapshot) + ".index");
    }

    private static Path receipt(Path world, String receiptId, boolean undone) throws IOException {
        Path path = directory(world).resolve(id(receiptId) + (undone ? ".undone.json" : ".json"));
        require(Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) && Files.size(path) <= (64L << 20),
                "journal not found or too large");
        return path;
    }

    private record Scope(String snapshot, String dimension, BlockPos min, BlockPos max) {
        static Scope read(Path world, String snapshot) throws IOException {
            var row = SharedSelections.get(world, id(snapshot));
            return new Scope(snapshot, (String)row.get("dimension"), point(row.get("min")), point(row.get("max")));
        }

        private static BlockPos point(Object value) {
            int[] p = (int[])value;
            return new BlockPos(p[0], p[1], p[2]);
        }

        String key() {
            return snapshot + "/" + dimension + "/" + min.toShortString() + "/" + max.toShortString();
        }

        void check(BlockPos p) {
            require(p.getX() >= min.getX() && p.getX() <= max.getX()
                    && p.getY() >= min.getY() && p.getY() <= max.getY()
                    && p.getZ() >= min.getZ() && p.getZ() <= max.getZ(), "outside saved selection");
        }

        void authorize(UUID actor) {
            require(actor != null, "identity required");
            RegionLocks.requireHeld(actor, dimension, min, snapshot);
            RegionLocks.requireHeld(actor, dimension, max, snapshot);
        }
    }

    private static Index read(Path world, Scope scope) throws IOException {
        Path file = indexFile(world, scope.snapshot);
        Index empty = new Index(scope.key(), EMPTY, 0, List.of());
        if (Files.notExists(file, LinkOption.NOFOLLOW_LINKS)) return empty;
        require(Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) && Files.size(file) <= (8L << 20), "invalid index");
        Index state = JSON.fromJson(Files.readString(file), Index.class);
        require(state != null && state.scope != null && state.entries != null
                && state.cursor >= 0 && state.cursor <= state.entries.size(), "invalid cursor");
        id(state.revision);
        // A redrawn snapshot starts a new timeline. Never replay a prior range.
        return state.scope.equals(scope.key()) ? state : empty;
    }

    private static void write(Path world, Scope scope, int cursor, List<Entry> entries) throws IOException {
        Path file = indexFile(world, scope.snapshot);
        Path tmp = Files.createTempFile(file.getParent(), "history-", ".tmp");
        try {
            var state = new Index(scope.key(), UUID.randomUUID().toString(), cursor, entries);
            Files.writeString(tmp, JSON.toJson(state));
            require(Files.size(tmp) <= (8L << 20), "index full");
            Files.move(tmp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    static Map<String,Object> list(Path world, String snapshot) throws IOException {
        Index state = read(world, Scope.read(world, snapshot));
        var result = new ArrayList<Map<String,Object>>();
        for (Entry entry : state.entries) {
            result.add(Map.of("index", result.size()+1, "title", entry.title, "actor", entry.actor,
                    "createdAt", entry.createdAt, "count", entry.count, "animation", entry.animation));
        }
        return Map.of("revision", state.revision, "entries", result, "cursor", state.cursor,
                "canUndo", state.cursor > 0, "canRedo", state.cursor < result.size());
    }

    private static Entry top(Index state, boolean undo) {
        int i = undo ? state.cursor-1 : state.cursor;
        require(i >= 0 && i < state.entries.size(), undo ? "nothing to undo" : "nothing to redo");
        return state.entries.get(i);
    }

    private static JsonObject journal(Path world, Scope scope, Entry entry, boolean undone) throws IOException {
        var file = receipt(world, entry.receipt, undone);
        try (var reader = Files.newBufferedReader(file)) {
            JsonObject p = JsonParser.parseReader(reader).getAsJsonObject();
            require(!p.has("id") || entry.receipt.equals(p.get("id").getAsString()), "journal id mismatch");
            require(scope.dimension.equals(p.get("dimension").getAsString()), "dimension mismatch");
            JsonArray rows = p.getAsJsonArray("changes");
            require(rows.size() == entry.count && entry.count > 0 && entry.count <= Region.MAX_CHANGES,
                    "invalid journal count");
            for (var element : rows) {
                var change = element.getAsJsonArray();
                require(change.size() == 5, "invalid change");
                scope.check(Region.position(change));
            }
            return p;
        }
    }

    static void verifyUndo(Path world, String snapshot, String receiptId) throws IOException {
        Scope scope = Scope.read(world, snapshot);
        Entry entry = top(read(world, scope), true);
        require(entry.receipt.equals(receiptId), "undo does not match stack top");
        journal(world, scope, entry, false);
    }

    static JsonObject prepare(Path world, String snapshot, UUID actor, String action, String revision) throws IOException {
        Scope scope = Scope.read(world, snapshot);
        scope.authorize(actor);
        Index state = read(world, scope);
        require(state.revision.equals(revision), "version changed");
        boolean undo = "undo".equals(action);
        require(undo || "redo".equals(action), "unknown action");
        Entry entry = top(state, undo);
        JsonObject p = journal(world, scope, entry, !undo);
        JsonObject request = new JsonObject();
        request.addProperty("id", undo ? entry.receipt : UUID.randomUUID().toString());
        if (!undo) {
            for (String key : List.of("dimension","min","max","terrain","changes","blocksPerTick","animation")) {
                if (p.has(key)) request.add(key, p.get(key));
            }
            request.addProperty("title", entry.title);
        }
        return request;
    }

    private static String label(String value, String fallback) {
        if (value == null || value.isBlank()) return fallback;
        String clean = value.strip().replaceAll("\\p{Cntrl}", "");
        return clean.substring(0, clean.offsetByCodePoints(0, Math.min(clean.codePointCount(0, clean.length()), 96)));
    }

    // Called only after Edit succeeds. In particular undo has already renamed
    // the receipt and a redo has written a fresh, independently undoable receipt.
    static void committed(Path world, String snapshot, String actorName, String action, String receiptId,
                          JsonObject plan, String animation) throws IOException {
        Scope scope = Scope.read(world, snapshot);
        Index state = read(world, scope);
        int cursor = state.cursor;
        List<Entry> entries = new ArrayList<>(state.entries);
        receipt(world, receiptId, "undo".equals(action));
        switch (action) {
            case "build" -> {
                entries.subList(cursor, entries.size()).clear();
                String title = plan.has("title") && plan.get("title").isJsonPrimitive()
                        ? plan.get("title").getAsString() : null;
                int count = plan.getAsJsonArray("changes").size();
                entries.add(new Entry(receiptId, label(title, "施工 " + (cursor+1)), label(actorName, "未知玩家"),
                        Instant.now().toString(), count, label(animation, "none")));
                cursor++;
            }
            case "undo" -> {
                require(top(state, true).receipt.equals(receiptId), "undo does not match stack top");
                cursor--;
            }
            case "redo" -> {
                Entry entry = top(state, false);
                require(!receiptId.equals(entry.receipt), "redo requires fresh receipt");
                entries.set(cursor++, new Entry(receiptId, entry.title, entry.actor, entry.createdAt, entry.count, entry.animation));
            }
            default -> throw new IllegalArgumentException("History unknown action");
        }
        write(world, scope, cursor, entries);
    }

    private static final class Delta {
        final String before;
        String after;
        Delta(String before, String after) { this.before = before; this.after = after; }
    }

    static Map<String,Object> diff(Path world, String snapshot, int from, int to) throws IOException {
        Scope scope = Scope.read(world, snapshot);
        Index state = read(world, scope);
        int low = Math.min(from, to), high = Math.max(from, to);
        require(low >= 0 && high <= state.entries.size(), "invalid version range");
        // Visit the original journals in ascending order, folding repeat writes
        // to each coordinate. Reverse comparisons just swap the final pairs.
        var changes = new LinkedHashMap<BlockPos,Delta>();
        var palette = new HashMap<String,String>();
        for (int i = low; i < high; i++) {
            JsonObject plan = journal(world, scope, state.entries.get(i), i >= state.cursor);
            for (var element : plan.getAsJsonArray("changes")) {
                var row = element.getAsJsonArray();
                BlockPos p = Region.position(row);
                String before = palette.computeIfAbsent(row.get(3).getAsString(), s -> s);
                String after = palette.computeIfAbsent(row.get(4).getAsString(), s -> s);
                Delta old = changes.get(p);
                if (old == null) changes.put(p, new Delta(before, after));
                else old.after = after;
            }
        }
        int added = 0, removed = 0, changed = 0;
        Map<String,Integer> counts = new TreeMap<>();
        var samples = new ArrayList<Object[]>();
        for (var item : changes.entrySet()) {
            Delta pair = item.getValue();
            String before = from < to ? pair.before : pair.after;
            String after = from < to ? pair.after : pair.before;
            if (before.equals(after)) continue;
            if (before.equals("minecraft:air")) added++;
            else if (after.equals("minecraft:air")) removed++;
            else changed++;
            if (!before.equals("minecraft:air")) counts.merge(before, -1, Integer::sum);
            if (!after.equals("minecraft:air")) counts.merge(after, 1, Integer::sum);
            if (samples.size() < 100) {
                var pos = item.getKey();
                samples.add(new Object[]{pos.getX(), pos.getY(), pos.getZ(), before, after});
            }
        }
        var materials = new ArrayList<Map<String,Object>>();
        counts.forEach((name, n) -> {
            if (n != 0) materials.add(Map.of("state", name, "delta", n));
        });
        return Map.of("added", added, "removed", removed, "changed", changed, "materials", materials, "samples", samples);
    }
}
