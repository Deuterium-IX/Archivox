package cc.deuterium.archivox;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.text.Normalizer;
import java.time.Instant;
import java.util.*;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import net.minecraft.resources.ResourceLocation;

/**
 * Per-world snapshots with immutable block files. The bridge authenticates the caller and scans
 * their live selection on the server thread. Only detached values reach here.
 * The atomic index swap publishes a new generation before retiring old blocks.
 */
final class SharedSelections {
    private static final Gson JSON = new Gson();
    private static final int LIMIT = 512, INDEX_BYTES = 2 << 20;
    private static final long QUOTA = 1L << 30;
    private static final int FORMAT = 0x41585331; // AXS1
    private static final String INDEX = "index.json";
    private static final Set<String> FIELDS = Set.of("id","name","path","ownerName","ownerUuid",
            "createdAt","dimension","min","max","blockCount");
    private static final Set<String> CURRENT = new HashSet<>(FIELDS);
    static { CURRENT.addAll(Set.of("version", "updatedAt", "dataId")); }
    private SharedSelections() {}

    private static Path directory(Path world) throws IOException {
        Path dir = world.resolve("archivox-selections");
        if (Files.isSymbolicLink(dir)) throw new IOException("Invalid selection directory");
        return dir;
    }

    private static void require(boolean ok, String message) {
        if (!ok) throw new IllegalArgumentException(message);
    }

    private static String text(JsonElement value) {
        require(value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isString(), "Expected a string");
        return value.getAsString();
    }

    private static String label(String raw, int limit) {
        require(raw.length() <= limit * 2, "Shared selection label too long");
        String s = Normalizer.normalize(raw.strip(), Normalizer.Form.NFC);
        require(!s.isBlank() && s.codePointCount(0, s.length()) <= limit && !s.equals(".") && !s.equals("..")
                && s.codePoints().noneMatch(c -> c == '/' || c == '\\' || Character.isISOControl(c)
                    || Character.getType(c) == Character.FORMAT || Character.getType(c) == Character.SURROGATE),
                "Invalid shared selection label (1.." + limit + " characters)");
        return s;
    }

    private record Location(String name, List<String> path) {
        static Location parse(JsonObject input) {
            String name = label(text(input.get("name")), 64);
            var folders = new ArrayList<String>();
            if (input.has("path")) {
                var path = input.get("path");
                require(path.isJsonArray() && path.getAsJsonArray().size() <= 8, "Expected at most 8 folders");
                for (var item : path.getAsJsonArray()) folders.add(label(text(item), 32));
            }
            return new Location(name, List.copyOf(folders));
        }

        String key() {
            return key(name, path);
        }

        static String key(Object name, Object path) {
            var result = new StringBuilder();
            for (var part : (List<?>) path) result.append(part).append('/');
            return result.append(name).toString().toLowerCase(Locale.ROOT);
        }
    }

    private static String uuid(String value) {
        require(value.length() == 36 && UUID.fromString(value).toString().equals(value), "Invalid selection UUID");
        return value;
    }

    private static int number(JsonElement element) {
        require(element.isJsonPrimitive() && element.getAsJsonPrimitive().isNumber(), "Expected integer");
        return Integer.parseInt(element.getAsString());
    }

    private static int[] point(JsonElement element) {
        var p = element.getAsJsonArray();
        require(p.size() == 3, "Expected XYZ");
        return new int[]{number(p.get(0)), number(p.get(1)), number(p.get(2))};
    }

    private record Bounds(int[] min, int[] max) {
        Bounds {
            min = min.clone();
            max = max.clone();
            require(min.length == 3 && max.length == 3, "Expected XYZ");
            long volume = 1;
            for (int i = 0; i < 3; i++) {
                int limit = i == 1 ? 2048 : 30_000_000;
                require(min[i] >= -limit && max[i] < limit && min[i] <= max[i], "Invalid selection bounds");
                volume *= max[i] - min[i] + 1L;
                require(volume <= Region.MAX_CELLS, "Selection exceeds snapshot limit");
            }
        }

        int width() { return max[0] - min[0] + 1; }
        int depth() { return max[2] - min[2] + 1; }
        int volume() { return width() * depth() * (max[1] - min[1] + 1); }

        int index(int x, int y, int z) {
            require(x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1] && z >= min[2] && z <= max[2],
                    "Block outside shared selection");
            return ((y-min[1])*depth() + z-min[2])*width() + x-min[0];
        }

        Object[] row(int index, String state) {
            return new Object[]{min[0]+index%width(), min[1]+index/width()/depth(), min[2]+index/width()%depth(), state};
        }
    }

    private static Map<String,Object> entry(Location loc, String id, String owner, String player, String time,
            String dimension, Bounds bounds, int count) {
        require(dimension.length() <= 256 && ResourceLocation.parse(dimension).toString().equals(dimension),
                "Invalid dimension");
        require(count >= 0 && count <= bounds.volume(), "Invalid snapshot count");
        return Map.of("id", uuid(id), "name", loc.name(), "path", loc.path(), "ownerUuid", uuid(owner),
                "ownerName", label(player, 64), "createdAt", Instant.parse(time).toString(), "dimension", dimension,
                "min", bounds.min(), "max", bounds.max(), "blockCount", count);
    }

    static List<Map<String,Object>> list(Path world) throws IOException {
        Path file = directory(world).resolve(INDEX);
        if (Files.notExists(file, LinkOption.NOFOLLOW_LINKS)) return List.of();
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) || Files.size(file) > INDEX_BYTES)
            throw new IOException("Invalid shared selection index");
        var items = new ArrayList<Map<String,Object>>();
        var ids = new HashSet<String>();
        var names = new HashSet<String>();
        try {
            var data = JsonParser.parseString(Files.readString(file)).getAsJsonArray();
            require(data.size() <= LIMIT, "Too many snapshots");
            for (var element : data) {
                var row = element.getAsJsonObject();
                boolean legacy = row.keySet().equals(FIELDS);
                require(legacy || row.keySet().equals(CURRENT), "Invalid metadata");
                Location loc = Location.parse(row);
                String id = text(row.get("id"));
                require(ids.add(id) && names.add(loc.key()), "Duplicate shared selection");
                var item = new HashMap<>(entry(loc, id, text(row.get("ownerUuid")), text(row.get("ownerName")),
                        text(row.get("createdAt")), text(row.get("dimension")),
                        new Bounds(point(row.get("min")), point(row.get("max"))), number(row.get("blockCount"))));
                item.put("version", legacy ? id : uuid(text(row.get("version"))));
                item.put("dataId", legacy ? id : uuid(text(row.get("dataId"))));
                item.put("updatedAt", legacy ? item.get("createdAt") : Instant.parse(text(row.get("updatedAt"))).toString());
                items.add(item);
            }
        } catch (RuntimeException e) {
            throw new IOException("Shared selection index is corrupt; refusing to overwrite it", e);
        }
        return List.copyOf(items);
    }

    static Map<String,Object> get(Path world, String id) throws IOException {
        uuid(id);
        for (var row : list(world)) if (id.equals(row.get("id"))) return row;
        throw new IllegalArgumentException("Snapshot not found");
    }

    private static void available(List<Map<String,Object>> items, Location loc) {
        require(items.size() < LIMIT, "Limit is 512 shared selections per world");
        String key = loc.key();
        for (var row : items) {
            require(!Location.key(row.get("name"), row.get("path")).equals(key), "Name already used in this folder");
        }
    }

    // Constructed on the game thread from a verified session and current player list.
    record Actor(UUID id, boolean onlineOperator) {
        boolean canManage(Map<String, Object> row) {
            return onlineOperator || id.toString().equals(row.get("ownerUuid"));
        }
    }

    private static Map<String,Object> checked(Map<String,Object> row, Actor actor, JsonObject request) {
        require(actor.canManage(row), "Snapshot owner or online operator required");
        require(row.get("version").equals(text(request.get("version"))), "Snapshot version changed");
        return row;
    }

    static Map<String,Object> manageable(Path world, Actor actor, JsonObject request) throws IOException {
        return checked(get(world, text(request.get("id"))), actor, request);
    }

    // Any paired reader can request a new scan. Only the saved ID and generation
    // cross the trust boundary; coordinates and authorship come from the index.
    static Map<String,Object> refreshSource(Path world, JsonObject request) throws IOException {
        require(request.keySet().equals(Set.of("id", "version")), "Unexpected refresh field");
        var row = get(world, text(request.get("id")));
        require(row.get("version").equals(text(request.get("version"))), "Snapshot version changed");
        return row;
    }

    static synchronized Map<String,Object> refresh(Path world, JsonObject request, List<?> blocks) throws IOException {
        var row = refreshSource(world, request);
        return save(world, new Actor(UUID.fromString((String)row.get("ownerUuid")), false),
                (String)row.get("ownerName"), request, row, blocks);
    }

    private static Map<String,Object> remove(List<Map<String,Object>> items, Actor actor, JsonObject request) {
        String id = uuid(text(request.get("id")));
        for (var iter = items.iterator(); iter.hasNext();) {
            var row = iter.next();
            if (!id.equals(row.get("id"))) continue;
            checked(row, actor, request);
            iter.remove();
            return row;
        }
        throw new IllegalArgumentException("Snapshot not found");
    }

    private static void publish(Path dir, List<Map<String,Object>> items) throws IOException {
        byte[] index = JSON.toJson(items).getBytes(StandardCharsets.UTF_8);
        require(index.length <= INDEX_BYTES, "Selection index full");
        Path tmp = Files.createTempFile(dir, "index-", ".tmp");
        try {
            Files.write(tmp, index);
            Files.move(tmp, dir.resolve(INDEX), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            Files.deleteIfExists(tmp);
            throw e;
        }
    }

    private static Path blocksFile(Path dir, Map<String,Object> row) {
        return dir.resolve(row.get("dataId") + ".axs.gz");
    }

    private static void retire(Path file) {
        try {
            Files.deleteIfExists(file);
        } catch (IOException ex) {
            // Publication already committed; the unused file still counts towards quota.
            ArchivoxBridge.LOG.warn("Could not retire snapshot {}", file, ex);
        }
    }

    static synchronized Map<String,Object> delete(Path world, Actor actor, JsonObject request) throws IOException {
        var items = new ArrayList<>(list(world));
        var row = remove(items, actor, request);
        Path dir = directory(world);
        publish(dir, items);
        retire(blocksFile(dir, row));
        return Map.of("ok", true);
    }

    private static Location destination(JsonObject request) {
        Location loc = Location.parse(request);
        require(!loc.path().isEmpty(), "Expected at least one folder");
        return loc;
    }

    static synchronized Map<String,Object> rename(Path world, Actor actor, JsonObject request) throws IOException {
        var items = new ArrayList<>(list(world));
        var row = remove(items, actor, request);
        var loc = destination(request);
        available(items, loc);
        row.put("name", loc.name());
        row.put("path", loc.path());
        row.put("version", UUID.randomUUID().toString());
        row.put("updatedAt", Instant.now().toString());
        items.add(row);
        publish(directory(world), items);
        return row;
    }

    static synchronized Map<String,Object> save(Path world, Actor actor, String player, JsonObject request,
            Map<String,?> verifiedSelection, List<?> blocks) throws IOException {
        var items = new ArrayList<>(list(world));
        var old = request.has("id") ? remove(items, actor, request) : null;
        var loc = old != null && !request.has("replace")
                ? Location.parse(JSON.toJsonTree(old).getAsJsonObject()) : destination(request);
        available(items, loc);
        var bounds = new Bounds((int[])verifiedSelection.get("min"), (int[])verifiedSelection.get("max"));
        String generation = UUID.randomUUID().toString();
        String id = old == null ? generation : (String)old.get("id");
        String now = Instant.now().toString();
        var metadata = new HashMap<>(entry(loc, id,
                old == null ? actor.id().toString() : (String)old.get("ownerUuid"),
                old == null ? player : (String)old.get("ownerName"),
                old == null ? now : (String)old.get("createdAt"),
                (String)verifiedSelection.get("dimension"), bounds, blocks.size()));
        metadata.put("version", generation);
        metadata.put("dataId", generation);
        metadata.put("updatedAt", now);
        items.add(metadata);
        Path dir = Files.createDirectories(directory(world));
        Path previous = old == null ? null : blocksFile(dir, old);
        long remaining = QUOTA;
        try (var files = Files.newDirectoryStream(dir, "*.axs.gz")) {
            for (Path file : files) {
                if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Invalid snapshot file");
                if (file.equals(previous)) continue;
                remaining -= Files.size(file);
                if (remaining <= 0) throw new IOException("Shared snapshot quota reached");
            }
        }
        Path target = blocksFile(dir, metadata);
        Path tmp = Files.createTempFile(dir, "snapshot-", ".tmp");
        try {
            try (var out = new DataOutputStream(new BufferedOutputStream(new GZIPOutputStream(Files.newOutputStream(tmp))))) {
                writeBlocks(out, id, bounds, blocks);
            }
            if (Files.size(tmp) > remaining) throw new IOException("Snapshot exceeds world quota (1 GiB)");
            Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE);
            try {
                publish(dir, items);
            } catch (IOException | RuntimeException e) {
                Files.deleteIfExists(target);
                throw e;
            }
            if (previous != null) retire(previous);
        } finally {
            Files.deleteIfExists(tmp);
        }
        return metadata;
    }

    // Each state is encoded once, at its first occurrence. Only plain block
    // state identifiers are archived, never entity NBT, commands or inventories.
    private static void writeBlocks(DataOutputStream out, String id, Bounds bounds, List<?> blocks) throws IOException {
        out.writeInt(FORMAT);
        out.writeUTF(id);
        for (int v : bounds.min()) out.writeInt(v);
        for (int v : bounds.max()) out.writeInt(v);
        out.writeInt(blocks.size());
        var palette = new HashMap<String,Integer>();
        var seen = new BitSet(bounds.volume());
        int chars = 0;
        for (var block : blocks) {
            var row = (Object[])block;
            int index = bounds.index((int)row[0], (int)row[1], (int)row[2]);
            require(!seen.get(index), "Duplicate snapshot position");
            seen.set(index);
            out.writeInt(index);
            String state = (String)row[3];
            Integer code = palette.get(state);
            if (code == null) {
                chars += state.length();
                checkState(state, palette.size(), chars);
                palette.put(state, palette.size());
                out.writeInt(-1);
                out.writeUTF(state);
            } else out.writeInt(code);
        }
    }

    private static void checkState(String state, int size, int chars) {
        require(size < 65536 && chars <= 8_388_608 && !state.isEmpty() && state.length() <= 4096
                && state.matches("[a-z0-9_.:/=,\\[\\]-]+"), "Unsupported snapshot palette");
    }

    static synchronized Map<String,Object> snapshot(Path world, String id) throws IOException {
        var result = new HashMap<>(get(world, id));
        var bounds = new Bounds((int[])result.get("min"), (int[])result.get("max"));
        Path file = blocksFile(directory(world), result);
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Snapshot file unavailable");
        try (var in = new DataInputStream(new BufferedInputStream(new GZIPInputStream(Files.newInputStream(file))))) {
            require(in.readInt() == FORMAT && in.readUTF().equals(id), "Wrong snapshot");
            for (int v : bounds.min()) require(v == in.readInt(), "Inconsistent minimum");
            for (int v : bounds.max()) require(v == in.readInt(), "Inconsistent maximum");
            int count = in.readInt();
            require(count == (int)result.get("blockCount"), "Invalid snapshot size");
            var rows = new ArrayList<Object[]>(count);
            var palette = new ArrayList<String>();
            var seen = new BitSet(bounds.volume());
            int chars = 0;
            for (int i = 0; i < count; i++) {
                int index = in.readInt(), code = in.readInt();
                require(index >= 0 && index < bounds.volume() && !seen.get(index), "Invalid snapshot position");
                seen.set(index);
                if (code == -1) {
                    String state = in.readUTF();
                    chars += state.length();
                    checkState(state, palette.size(), chars);
                    code = palette.size();
                    palette.add(state);
                }
                require(code >= 0 && code < palette.size(), "Invalid snapshot palette index");
                rows.add(bounds.row(index, palette.get(code)));
            }
            require(in.read() == -1, "Unexpected snapshot data");
            result.put("blocks", rows);
            return result;
        } catch (IOException | IllegalArgumentException e) {
            throw new IOException("Damaged or incomplete shared snapshot", e);
        }
    }
}
