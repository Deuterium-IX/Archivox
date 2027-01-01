package com.lanstard.worldsmith.sim;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.lanstard.worldsmith.core.world.Grid.Bounds;
import com.lanstard.worldsmith.core.world.Grid.Pos;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

import static com.lanstard.worldsmith.core.io.JsonInput.*;
import static com.lanstard.worldsmith.core.world.Grid.*;

public final class SimWorld {
    public static final int MIN_Y = -64, MAX_Y = 319, SEA_LEVEL = 63;
    static final int EMPTY_HEIGHT = MIN_Y - 1;
    static final int LIMIT = 30_000_000;
    static final int SECTION_COUNT = (MAX_Y - MIN_Y + 1) / 16;
    static final String DIMENSION = "minecraft:overworld";
    private static final int MAX_HISTORY = 64;
    private static final int[][] SKY_DIRECTIONS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    private static final Section AIR = new Section((char) 0, null, false);
    private static final Chunk EMPTY = new Chunk(new Section[SECTION_COUNT], null, null, null, null, null, null, Map.of());
    private static final Snapshot BLANK = new Snapshot(Map.of(), Environment.DEFAULT);

    private final SimAssetCatalog assets;
    private final Palette<SimAssetCatalog.State> states = new Palette<>();
    private final Palette<String> biomes = new Palette<>();
    private final Map<String, Branch> branches = new LinkedHashMap<>();
    private String active = "main";
    private volatile View view;
    private Consumer<JsonObject> events = ignored -> {};
    private long transaction;

    public SimWorld(SimAssetCatalog assets) {
        this.assets = assets;
        blockId("minecraft:air");
        biomeId(SimAssetCatalog.PLAINS);
        branches.put(active, new Branch(BLANK, BLANK));
        view = new View(BLANK, Map.of(), 0, active, this);
    }

    SimAssetCatalog assets() { return assets; }
    char blockId(String spec) {
        String key = SimAssetCatalog.canonical(spec);
        return states.id(key, () -> assets.state(key));
    }

    SimAssetCatalog.State state(int id) { return states.get(id); }
    char biomeId(String spec) {
        String name = SimAssetCatalog.resourceId(spec);
        if (!assets.hasBiome(name)) {
            throw new IllegalArgumentException("Unknown biome: " + name);
        }
        return biomes.id(name, () -> name);
    }

    String biomeName(int id) { return biomes.get(id); }

    View view() { return view; }
    void onUpdate(Consumer<JsonObject> listener) { events = listener; }

    static void check(Pos at) {
        if (at.x() < -LIMIT || at.x() >= LIMIT || at.z() < -LIMIT || at.z() >= LIMIT || at.y() < MIN_Y || at.y() > MAX_Y) {
            throw new IllegalArgumentException("Coordinates are outside the dimension: " + at);
        }
    }

    static Bounds checked(Bounds area, int maxEdge, long maxVolume) {
        check(area.min());
        check(area.max());
        if (area.sx() < 1 || area.sy() < 1 || area.sz() < 1 || area.sx() > maxEdge || area.sy() > maxEdge
                || area.sz() > maxEdge || area.volume() > maxVolume) {
            throw new IllegalArgumentException("Bounds exceed max edge " + maxEdge + " or volume " + maxVolume);
        }
        return area;
    }

    record Environment(long time, boolean daylight, String weather, boolean weatherCycle, Map<String, JsonObject> bookmarks) {
        static final Environment DEFAULT = new Environment(6000, true, "clear", true, Map.of());

        JsonObject json() {
            JsonObject out = ok();
            out.addProperty("day_time", time);
            out.addProperty("game_time", 0);
            out.addProperty("weather", weather);
            out.addProperty("is_raining", !weather.equals("clear"));
            out.addProperty("is_thundering", weather.equals("thunder"));
            out.addProperty("do_daylight_cycle", daylight);
            out.addProperty("do_weather_cycle", weatherCycle);
            JsonArray list = new JsonArray();
            bookmarks.values().forEach(list::add);
            out.add("bookmarks", list);
            return out;
        }
    }

    record Snapshot(Map<Long, Chunk> chunks, Environment environment) {}

    record View(Snapshot snapshot, Map<Long, Long> revisions, long revision, String branch, SimWorld world) {
        Chunk chunk(int cx, int cz) { return snapshot.chunks.getOrDefault(chunkKey(cx, cz), EMPTY); }
        int block(int x, int y, int z) { return chunk(x >> 4, z >> 4).block(x & 15, y, z & 15); }
        int biome(int x, int z) { return chunk(x >> 4, z >> 4).biome(x & 15, z & 15); }
        int height(int x, int z) { return chunk(x >> 4, z >> 4).height(x & 15, z & 15); }
        int ground(int x, int z) { return chunk(x >> 4, z >> 4).ground(x & 15, z & 15); }
        int skyLight(int x, int y, int z) {
            Chunk column = chunk(x >> 4, z >> 4);
            int lx = x & 15, lz = z & 15;
            if (y > column.ceiling(lx, lz)) {
                return 15 - waterDepth(column, lx, y, lz);
            }
            if (y < MIN_Y || y > MAX_Y) {
                return 0;
            }
            int best = 0;
            for (int[] d : SKY_DIRECTIONS) {
                for (int r = 1; r <= 14; r++) {
                    int nx = x + d[0] * r, nz = z + d[1] * r;
                    Chunk nc = chunk(nx >> 4, nz >> 4);
                    if (y > nc.ceiling(nx & 15, nz & 15)) {
                        best = Math.max(best, 15 - r - waterDepth(nc, nx & 15, y, nz & 15));
                        break;
                    }
                    // Stop horizontal skylight leak through opaque walls
                    if (nc.block(nx & 15, y, nz & 15) != 0) {
                        break;
                    }
                }
            }
            return best;
        }

        private int waterDepth(Chunk chunk, int x, int y, int z) {
            int depth = 0;
            for (int scan = chunk.height(x, z); scan >= Math.max(y, MIN_Y) && depth < 15; scan--) {
                if (isWater(chunk.block(x, scan, z))) depth++;
            }
            return depth;
        }

        private boolean isWater(int state) {
            return state != 0 && world.state(state).id().equals("minecraft:water");
        }
        String nbt(int x, int y, int z) {
            return chunk(x >> 4, z >> 4).entities.get(cell(x & 15, y, z & 15));
        }
        long chunkRevision(int cx, int cz) { return revisions.getOrDefault(chunkKey(cx, cz), 0L); }
        Environment environment() { return snapshot.environment; }

        Bounds loadedBounds() {
            if (snapshot.chunks.isEmpty()) return null;
            int minCx = Integer.MAX_VALUE, maxCx = Integer.MIN_VALUE;
            int minCz = Integer.MAX_VALUE, maxCz = Integer.MIN_VALUE;
            int minY = MAX_Y, maxY = MIN_Y;
            for (var entry : snapshot.chunks.entrySet()) {
                int cx = chunkX(entry.getKey()), cz = chunkZ(entry.getKey());
                minCx = Math.min(minCx, cx);
                maxCx = Math.max(maxCx, cx);
                minCz = Math.min(minCz, cz);
                maxCz = Math.max(maxCz, cz);
                Chunk chunk = entry.getValue();
                short[] heights = chunk.heights;
                if (heights != null) {
                    for (short height : heights) {
                        if (height >= MIN_Y) maxY = Math.max(maxY, height);
                    }
                }
                for (int sy = 0; sy < SECTION_COUNT; sy++) {
                    Section sec = chunk.section(sy);
                    if (sec.blocks() != null || (sec.uniform() != 0 && !world.state(sec.uniform()).air())) {
                        minY = Math.min(minY, MIN_Y + sy * 16);
                        break;
                    }
                }
            }
            return new Bounds(new Pos(minCx << 4, minY <= maxY ? minY : 0, minCz << 4),
                    new Pos((maxCx << 4) + 15, minY <= maxY ? maxY : 64, (maxCz << 4) + 15));
        }
    }

    record Section(char uniform, char[] blocks, boolean emits) {
        char get(int index) { return blocks == null ? uniform : blocks[index]; }

        char[] copyValues() {
            if (blocks != null) { return blocks.clone(); }
            char[] copy = new char[4096];
            Arrays.fill(copy, uniform);
            return copy;
        }

        static Section compact(char[] values, SimWorld world) {
            char first = values[0];
            boolean uniform = true, emits = world.state(first).emission() > 0;
            for (int i = 1; i < values.length; i++) {
                if (values[i] != first) {
                    uniform = false;
                    if (!emits) { emits = world.state(values[i]).emission() > 0; }
                }
                if (!uniform && emits) { break; }
            }
            if (!uniform) { return new Section((char) 0, values, emits); }
            return first == 0 ? AIR : new Section(first, null, emits);
        }
    }

    record Chunk(Section[] sections, char[] biomes, short[] biomeMinY, short[] biomeMaxY,
                 short[] heights, short[] grounds, short[] ceilings, Map<Integer, String> entities) {
        Section section(int index) { return sections[index] == null ? AIR : sections[index]; }
        int block(int x, int y, int z) {
            return y < MIN_Y || y > MAX_Y ? 0 : section((y - MIN_Y) >> 4).get(index(x, y, z));
        }
        int biome(int x, int z) { return biomes == null ? 0 : biomes[column(x, z)]; }
        int biomeMinY(int x, int z) { return biomeMinY == null ? MIN_Y : biomeMinY[column(x, z)]; }
        int biomeMaxY(int x, int z) { return biomeMaxY == null ? MAX_Y : biomeMaxY[column(x, z)]; }
        int height(int x, int z) { return heights == null ? EMPTY_HEIGHT : heights[column(x, z)]; }
        int ground(int x, int z) { return grounds == null ? EMPTY_HEIGHT : grounds[column(x, z)]; }
        int ceiling(int x, int z) { return ceilings == null ? EMPTY_HEIGHT : ceilings[column(x, z)]; }
    }

    private static int column(int x, int z) { return (z << 4) | x; }
    private static int index(int x, int y, int z) { return ((y & 15) << 8) | column(x, z); }
    private static int cell(int x, int y, int z) { return ((y - MIN_Y) << 8) | column(x, z); }

    final class Edit {
        private final View base;
        private final Map<Long, MutableChunk> chunks = new HashMap<>();

        Edit(View base) { this.base = base; }

        View base() { return base; }

        int block(int x, int y, int z) {
            if (y < MIN_Y || y > MAX_Y) { return 0; }
            MutableChunk chunk = chunks.get(chunkKey(x >> 4, z >> 4));
            return chunk == null ? base.block(x, y, z) : chunk.block(x & 15, y, z & 15);
        }

        void set(int x, int y, int z, char id) {
            if (x < -LIMIT || x >= LIMIT || z < -LIMIT || z >= LIMIT || y < MIN_Y || y > MAX_Y) {
                throw new IllegalArgumentException("Block is outside the dimension");
            }
            long key = chunkKey(x >> 4, z >> 4);
            MutableChunk chunk = chunks.get(key);
            if (chunk == null) {
                Chunk old = base.chunk(x >> 4, z >> 4);
                if (old.block(x & 15, y, z & 15) == id) { return; }
                chunk = new MutableChunk(old);
                chunks.put(key, chunk);
            }
            chunk.set(x & 15, y, z & 15, id);
        }

        void setBiome(int x, int z, char id) {
            setBiome(x, z, id, MIN_Y, MAX_Y);
        }

        void setBiome(int x, int z, char id, int minY, int maxY) {
            mutable(x, z).setBiome(x & 15, z & 15, id, Math.max(MIN_Y, minY), Math.min(MAX_Y, maxY));
        }

        void setNbt(int x, int y, int z, String nbt) {
            check(new Pos(x, y, z));
            mutable(x, z).setNbt(cell(x & 15, y, z & 15), nbt);
        }

        private MutableChunk mutable(int x, int z) {
            return chunks.computeIfAbsent(chunkKey(x >> 4, z >> 4), key -> new MutableChunk(base.chunk(x >> 4, z >> 4)));
        }

        Map<Long, ChunkChange> finish() {
            Map<Long, ChunkChange> changes = new HashMap<>();
            chunks.forEach((key, mutable) -> {
                ChunkChange change = mutable.finish();
                if (change != null) { changes.put(key, change); }
            });
            return changes;
        }
    }

    private final class MutableChunk {
        private final Chunk before;
        private final char[][] edits = new char[SECTION_COUNT][];
        private final BitSet dirty = new BitSet(256);
        private char[] biomeEdits;
        private short[] biomeMinYEdits;
        private short[] biomeMaxYEdits;
        private Map<Integer, String> entities;

        MutableChunk(Chunk before) { this.before = before; }

        int block(int x, int y, int z) {
            int section = (y - MIN_Y) >> 4;
            return edits[section] == null ? before.block(x, y, z) : edits[section][index(x, y, z)];
        }

        void set(int x, int y, int z, char id) {
            int section = (y - MIN_Y) >> 4, index = index(x, y, z);
            char[] values = edits[section];
            int old = values == null ? before.section(section).get(index) : values[index];
            if (old == id) { return; }
            if (values == null) {
                values = before.section(section).copyValues();
                edits[section] = values;
            }
            values[index] = id;
            dirty.set(column(x, z));
            int key = cell(x, y, z);
            if ((entities == null ? before.entities : entities).containsKey(key) && !state(old).id().equals(state(id).id())) {
                setNbt(key, null);
            }
        }

        void setBiome(int x, int z, char id) {
            setBiome(x, z, id, MIN_Y, MAX_Y);
        }

        void setBiome(int x, int z, char id, int minY, int maxY) {
            int col = column(x, z);
            if (biomeEdits == null) {
                if (before.biome(x, z) == id && before.biomeMinY(x, z) == minY && before.biomeMaxY(x, z) == maxY) { return; }
                biomeEdits = before.biomes == null ? new char[256] : before.biomes.clone();
            }
            biomeEdits[col] = id;
            if (biomeMinYEdits == null && (minY != MIN_Y || maxY != MAX_Y || before.biomeMinY != null || before.biomeMaxY != null)) {
                biomeMinYEdits = initBiomeBound(before.biomeMinY, (short) MIN_Y);
                biomeMaxYEdits = initBiomeBound(before.biomeMaxY, (short) MAX_Y);
            }
            if (biomeMinYEdits != null) {
                biomeMinYEdits[col] = (short) minY;
                biomeMaxYEdits[col] = (short) maxY;
            }
        }

        void setNbt(int index, String nbt) {
            if (entities == null) { entities = new HashMap<>(before.entities); }
            if (nbt == null) { entities.remove(index); } else { entities.put(index, nbt); }
        }

        ChunkChange finish() {
            Section[] next = before.sections.clone();
            int blocks = 0, biomeCount = 0;
            for (int i = 0; i < edits.length; i++) {
                char[] edit = edits[i];
                if (edit == null) { continue; }
                Section old = before.section(i);
                int difference = 0;
                for (int n = 0; n < edit.length; n++) {
                    if (old.get(n) != edit[n]) { difference++; }
                }
                if (difference > 0) {
                    Section result = Section.compact(edit, SimWorld.this);
                    next[i] = result == AIR ? null : result;
                    blocks += difference;
                }
            }
            char[] nextBiomes = before.biomes;
            short[] nextBiomeMinY = before.biomeMinY;
            short[] nextBiomeMaxY = before.biomeMaxY;
            if (biomeEdits != null) {
                boolean hasBiome = false;
                boolean hasCustomY = false;
                for (int i = 0; i < 256; i++) {
                    hasBiome |= biomeEdits[i] != 0;
                    int oldMinY = before.biomeMinY == null ? MIN_Y : before.biomeMinY[i];
                    int oldMaxY = before.biomeMaxY == null ? MAX_Y : before.biomeMaxY[i];
                    int newMinY = biomeMinYEdits == null ? oldMinY : biomeMinYEdits[i];
                    int newMaxY = biomeMaxYEdits == null ? oldMaxY : biomeMaxYEdits[i];
                    if (newMinY != MIN_Y || newMaxY != MAX_Y) { hasCustomY = true; }
                    if (biomeEdits[i] != (before.biomes == null ? 0 : before.biomes[i])
                            || newMinY != oldMinY || newMaxY != oldMaxY) { biomeCount++; }
                }
                if (biomeCount > 0) {
                    nextBiomes = hasBiome ? biomeEdits : null;
                    nextBiomeMinY = hasBiome && hasCustomY ? biomeMinYEdits : null;
                    nextBiomeMaxY = hasBiome && hasCustomY ? biomeMaxYEdits : null;
                }
            }
            Map<Integer, String> nextEntities = entities == null ? before.entities : Map.copyOf(entities);
            if (blocks == 0 && biomeCount == 0 && nextEntities.equals(before.entities)) { return null; }
            Chunk after = EMPTY;
            if (nextBiomes != null || !nextEntities.isEmpty() || Arrays.stream(next).anyMatch(Objects::nonNull)) {
                short[] heights = before.heights, grounds = before.grounds, ceilings = before.ceilings;
                if (blocks > 0) {
                    heights = heightCopy(heights);
                    grounds = heightCopy(grounds);
                    ceilings = heightCopy(ceilings);
                    for (int col = dirty.nextSetBit(0); col >= 0; col = dirty.nextSetBit(col + 1)) {
                        updateHeights(next, col, heights, grounds, ceilings);
                    }
                }
                after = new Chunk(next, nextBiomes, nextBiomeMinY, nextBiomeMaxY, heights, grounds, ceilings, nextEntities);
            }
            return new ChunkChange(before, after, blocks, biomeCount);
        }
    }

    private static short[] initBiomeBound(short[] old, short fallback) {
        if (old != null) { return old.clone(); }
        short[] arr = new short[256];
        Arrays.fill(arr, fallback);
        return arr;
    }

    private static short[] heightCopy(short[] old) {
        if (old != null) { return old.clone(); }
        short[] heights = new short[256];
        Arrays.fill(heights, (short) EMPTY_HEIGHT);
        return heights;
    }

    private void updateHeights(Section[] sections, int col, short[] heights, short[] grounds, short[] ceilings) {
        int top = EMPTY_HEIGHT, ground = EMPTY_HEIGHT, ceiling = EMPTY_HEIGHT;
        for (int section = sections.length - 1; section >= 0; section--) {
            Section blocks = sections[section];
            if (blocks == null) { continue; }
            int low = MIN_Y + section * 16;
            for (int y = 15; y >= 0; y--) {
                SimAssetCatalog.State block = state(blocks.get((y << 8) | col));
                if (!block.air() && top == EMPTY_HEIGHT) { top = low + y; }
                if (!block.air() && !block.fluid() && !block.flora() && ground == EMPTY_HEIGHT) { ground = low + y; }
                if (block.occludes() && ceiling == EMPTY_HEIGHT) { ceiling = low + y; }
                if (top != EMPTY_HEIGHT && ground != EMPTY_HEIGHT && ceiling != EMPTY_HEIGHT) { break; }
                if (blocks.blocks == null) { break; }
            }
            if (top != EMPTY_HEIGHT && ground != EMPTY_HEIGHT && ceiling != EMPTY_HEIGHT) { break; }
        }
        heights[col] = (short) top;
        grounds[col] = (short) ground;
        ceilings[col] = (short) ceiling;
    }

    record ChunkChange(Chunk before, Chunk after, int blocks, int biomes) {}
    record Change(long id, String label, String mode, long time, Map<Long, ChunkChange> chunks, int blocks) {}
    record Checkpoint(Snapshot snapshot, long time) {}
    record Commit(long id, int blocks, int biomes, int chunks, long revision) {}
    record DiffView(Snapshot baseline, View current) {}

    private static final class Branch {
        Snapshot head;
        Snapshot baseline;
        final ArrayDeque<Change> undo = new ArrayDeque<>();
        final ArrayDeque<Change> redo = new ArrayDeque<>();
        final Map<String, Checkpoint> checkpoints = new LinkedHashMap<>();

        Branch(Snapshot head, Snapshot baseline) {
            this.head = head;
            this.baseline = baseline;
        }
    }

    synchronized Commit commit(View base, Map<Long, ChunkChange> changes, String label, String mode, boolean record) {
        if (!active.equals(base.branch)) { throw new IllegalStateException("Active branch changed during edit"); }
        Branch branch = current();
        if (changes.isEmpty()) { return new Commit(++transaction, 0, 0, 0, view.revision); }
        Map<Long, Chunk> merged = new HashMap<>(branch.head.chunks);
        int blocks = 0, biomeCount = 0;
        for (var entry : changes.entrySet()) {
            long key = entry.getKey();
            ChunkChange change = entry.getValue();
            if (merged.getOrDefault(key, EMPTY) != change.before) {
                throw new IllegalStateException("Chunk changed during edit");
            }
            if (change.after == EMPTY) { merged.remove(key); } else { merged.put(key, change.after); }
            blocks += change.blocks;
            biomeCount += change.biomes;
        }
        long id = ++transaction;
        if (record) {
            branch.undo.addFirst(new Change(id, label, mode, System.currentTimeMillis(), Map.copyOf(changes), blocks));
            if (branch.undo.size() > MAX_HISTORY) { branch.undo.removeLast(); }
        }
        branch.redo.clear();
        branch.head = new Snapshot(Map.copyOf(merged), branch.head.environment);
        publish(changes.keySet(), "chunks");
        return new Commit(id, blocks, biomeCount, changes.size(), view.revision);
    }

    synchronized void setEnvironment(Environment environment) {
        Branch branch = current();
        if (!environment.equals(branch.head.environment)) {
            branch.head = new Snapshot(branch.head.chunks, environment);
            publish(Set.of(), "environment");
        }
    }

    synchronized JsonObject branch(JsonObject request) {
        String action = string(request, "action", "list");
        String name = value(request, "name", "branch", "branch_id") == null ? "" : name(value(request, "name", "branch", "branch_id"));
        switch (action) {
            case "list" -> {}
            case "create" -> {
                if (branches.size() >= 64 || name.isEmpty() || branches.containsKey(name)) {
                    throw new IllegalArgumentException("Branch exists or branch limit reached: " + name);
                }
                String source = string(request, "from", active);
                Branch original = namedBranch(source);
                Branch created = new Branch(original.head, original.baseline);
                created.undo.addAll(original.undo);
                created.redo.addAll(original.redo);
                created.checkpoints.putAll(original.checkpoints);
                branches.put(name, created);
                if (bool(request, "switch", false)) { switchBranch(name); } else { publish(Set.of(), "branch"); }
            }
            case "switch" -> switchBranch(name);
            case "delete" -> {
                if (active.equals(name) || name.equals("main")) {
                    throw new IllegalArgumentException("Cannot delete the active or main branch");
                }
                namedBranch(name);
                branches.remove(name);
                publish(Set.of(), "branch");
            }
            default -> throw new IllegalArgumentException("Unknown branch action: " + action);
        }
        JsonObject out = ok();
        out.addProperty("action", action);
        out.addProperty("active_branch", active);
        out.addProperty("branch", active);
        out.addProperty("world_revision", view.revision);
        out.add("branches", branchNames());
        return out;
    }

    private void switchBranch(String name) {
        Branch target = namedBranch(name);
        if (!active.equals(name)) {
            Set<Long> changed = changedKeys(current().head, target.head);
            active = name;
            publish(changed, "branch");
        }
    }

    private JsonArray branchNames() {
        JsonArray names = new JsonArray();
        branches.keySet().forEach(names::add);
        return names;
    }

    synchronized JsonObject reset(JsonObject request) {
        String mode = string(request, "mode", "empty");
        Branch branch = current();
        switch (mode) {
            case "mark_baseline" -> {
                Bounds scope = explicitBounds(request);
                branch.baseline = scope == null ? branch.head : syncBaselineRegion(branch.baseline, branch.head, scope);
                publish(Set.of(), "baseline");
            }
            case "empty", "flat" -> {
                Snapshot next = mode.equals("flat") ? flat(request) : BLANK;
                Set<Long> changed = changedKeys(branch.head, next);
                branch.head = next;
                branch.baseline = next;
                branch.undo.clear();
                branch.redo.clear();
                branch.checkpoints.clear();
                publish(changed, "reset");
            }
            default -> throw new IllegalArgumentException("Unknown reset mode: " + mode);
        }
        JsonObject out = stateJson();
        out.addProperty("mode", mode);
        return out;
    }

    private Snapshot syncBaselineRegion(Snapshot baseline, Snapshot head, Bounds area) {
        Edit edit = new Edit(new View(baseline, Map.of(), 0, active, this));
        for (long key : changedKeys(baseline, head)) {
            int x0 = chunkX(key) * 16, z0 = chunkZ(key) * 16;
            if (x0 + 15 < area.min().x() || x0 > area.max().x()
                    || z0 + 15 < area.min().z() || z0 > area.max().z()) {
                continue;
            }
            Chunk oldChunk = baseline.chunks.get(key);
            Chunk newChunk = head.chunks.get(key);
            for (int sy = 0; sy < SECTION_COUNT; sy++) {
                int yBase = MIN_Y + sy * 16;
                if (yBase + 15 < area.min().y() || yBase > area.max().y()) { continue; }
                Section from = oldChunk == null ? null : oldChunk.section(sy);
                Section to = newChunk == null ? null : newChunk.section(sy);
                if (from == to) { continue; }
                for (int i = 0; i < 4096; i++) {
                    int a = from == null ? 0 : from.get(i);
                    int b = to == null ? 0 : to.get(i);
                    if (a != b) {
                        int wx = x0 + (i & 15), wy = yBase + (i >> 8), wz = z0 + ((i >> 4) & 15);
                        if (area.contains(wx, wy, wz)) {
                            edit.set(wx, wy, wz, (char) b);
                        }
                    }
                }
            }
            Map<Integer, String> oldBe = oldChunk == null ? Map.of() : oldChunk.entities;
            Map<Integer, String> newBe = newChunk == null ? Map.of() : newChunk.entities;
            if (!oldBe.equals(newBe)) {
                Set<Integer> beKeys = new HashSet<>(oldBe.keySet());
                beKeys.addAll(newBe.keySet());
                for (int c : beKeys) {
                    int wx = x0 + (c & 15), wz = z0 + ((c >> 4) & 15), wy = MIN_Y + (c >> 8);
                    if (!area.contains(wx, wy, wz)) { continue; }
                    String nv = newBe.get(c);
                    if (!Objects.equals(oldBe.get(c), nv)) {
                        edit.setNbt(wx, wy, wz, nv);
                    }
                }
            }
            for (int z = 0; z < 16; z++) {
                int wz = z0 + z;
                if (wz < area.min().z() || wz > area.max().z()) { continue; }
                for (int x = 0; x < 16; x++) {
                    int wx = x0 + x;
                    if (wx < area.min().x() || wx > area.max().x()) { continue; }
                    int a = oldChunk == null ? 0 : oldChunk.biome(x, z);
                    int b = newChunk == null ? 0 : newChunk.biome(x, z);
                    int bMinY = newChunk == null ? MIN_Y : newChunk.biomeMinY(x, z);
                    int bMaxY = newChunk == null ? MAX_Y : newChunk.biomeMaxY(x, z);
                    int aMinY = oldChunk == null ? MIN_Y : oldChunk.biomeMinY(x, z);
                    int aMaxY = oldChunk == null ? MAX_Y : oldChunk.biomeMaxY(x, z);
                    if ((a != b || aMinY != bMinY || aMaxY != bMaxY)
                            && bMaxY >= area.min().y() && bMinY <= area.max().y()) {
                        edit.setBiome(wx, wz, (char) b, bMinY, bMaxY);
                    }
                }
            }
        }
        Map<Long, ChunkChange> changes = edit.finish();
        if (changes.isEmpty()) { return baseline; }
        Map<Long, Chunk> merged = new HashMap<>(baseline.chunks);
        changes.forEach((key, change) -> {
            if (change.after == EMPTY) { merged.remove(key); } else { merged.put(key, change.after); }
        });
        return new Snapshot(Map.copyOf(merged), baseline.environment);
    }

    private static Bounds explicitBounds(JsonObject request) {
        if (value(request, "bounds", "region") != null
                || (value(request, "min") != null && value(request, "max") != null)
                || (value(request, "origin") != null && value(request, "size") != null && value(request, "size").isJsonArray())) {
            return optionalBounds(request);
        }
        return null;
    }

    private Snapshot flat(JsonObject request) {
        int top = integer(request, "flat_y", integer(request, "y", integer(request, "height", 64)), MIN_Y, MAX_Y);
        Bounds horizontal = explicitBounds(request);
        int defaultRadius = value(request, "size") != null && value(request, "size").isJsonPrimitive()
                ? Math.max(1, Math.min(512, integer(request, "size", 128, 2, 1024) / 2)) : 64;
        int radius = integer(request, "radius", defaultRadius, 1, 512);
        if (horizontal == null) {
            horizontal = new Bounds(new Pos(-radius, MIN_Y, -radius), new Pos(radius - 1, top, radius - 1));
        }
        Bounds area = checked(new Bounds(new Pos(horizontal.min().x(), MIN_Y, horizontal.min().z()),
                new Pos(horizontal.max().x(), top, horizontal.max().z())), 1024, Long.MAX_VALUE);
        Edit edit = new Edit(new View(BLANK, Map.of(), 0, active, this));
        char bedrock = blockId("minecraft:bedrock"), stone = blockId("minecraft:stone");
        char dirt = blockId("minecraft:dirt"), grass = blockId(string(request, "block", "minecraft:grass_block"));
        for (int z = area.min().z(); z <= area.max().z(); z++) {
            for (int x = area.min().x(); x <= area.max().x(); x++) {
                for (int y = MIN_Y; y <= top; y++) {
                    edit.set(x, y, z, y == top ? grass : y == MIN_Y ? bedrock : y >= top - 3 ? dirt : stone);
                }
            }
        }
        Map<Long, Chunk> chunks = new HashMap<>();
        edit.finish().forEach((key, change) -> chunks.put(key, change.after));
        return new Snapshot(Map.copyOf(chunks), Environment.DEFAULT);
    }

    synchronized JsonObject stateJson() {
        JsonObject out = ok();
        var snapshot = view;
        out.addProperty("world_revision", snapshot.revision);
        out.addProperty("branch", active);
        out.addProperty("active_branch", active);
        out.add("branches", branchNames());
        out.addProperty("min_y", MIN_Y);
        out.addProperty("max_y", MAX_Y);
        out.addProperty("sea_level", SEA_LEVEL);
        out.addProperty("dimension", DIMENSION);
        JsonObject env = snapshot.environment().json();
        out.add("environment", env);
        out.addProperty("day_time", snapshot.environment().time());
        out.addProperty("is_raining", !"clear".equals(snapshot.environment().weather()));
        out.addProperty("is_thundering", "thunder".equals(snapshot.environment().weather()));
        JsonArray chunks = new JsonArray();
        for (long key : snapshot.snapshot.chunks.keySet().stream().sorted().toList()) {
            int cx = chunkX(key), cz = chunkZ(key);
            JsonArray row = new JsonArray(3);
            row.add(cx);
            row.add(cz);
            row.add(snapshot.revisions.getOrDefault(key, 0L));
            chunks.add(row);
        }
        out.add("chunks", chunks);
        out.addProperty("chunk_count", chunks.size());
        Bounds loaded = snapshot.loadedBounds();
        if (loaded != null) {
            JsonObject bounds = new JsonObject();
            bounds.add("min", xyz(loaded.min()));
            bounds.add("max", xyz(loaded.max()));
            out.add("loaded_bounds", bounds);
        }
        return out;
    }

    synchronized DiffView diffView() { return new DiffView(current().baseline, view); }

    synchronized JsonObject history(JsonObject request) {
        String action = string(request, "action", "list");
        JsonObject out = ok();
        out.addProperty("action", action);
        out.addProperty("dimension", DIMENSION);
        Branch branch = current();
        switch (action) {
            case "list" -> {
                JsonArray undo = new JsonArray(), redo = new JsonArray(), checkpoints = new JsonArray();
                branch.undo.forEach(change -> undo.add(historyRow(change)));
                branch.redo.forEach(change -> redo.add(historyRow(change)));
                branch.checkpoints.forEach((key, checkpoint) -> {
                    JsonObject row = new JsonObject();
                    row.addProperty("name", key);
                    row.addProperty("created_at_ms", checkpoint.time);
                    row.addProperty("tracked_blocks", countBlocks(checkpoint.snapshot));
                    checkpoints.add(row);
                });
                out.add("undo_stack", undo);
                out.add("redo_stack", redo);
                out.add("checkpoints", checkpoints);
            }
            case "checkpoint" -> {
                String name = name(value(request, "name", "checkpoint"));
                if (!branch.checkpoints.containsKey(name) && branch.checkpoints.size() >= MAX_HISTORY) {
                    throw new IllegalArgumentException("Checkpoint limit reached");
                }
                branch.checkpoints.put(name, new Checkpoint(branch.head, System.currentTimeMillis()));
                out.addProperty("name", name);
            }
            case "restore" -> {
                String name = name(value(request, "name", "checkpoint"));
                Checkpoint checkpoint = branch.checkpoints.get(name);
                if (checkpoint == null) { throw new IllegalArgumentException("Unknown checkpoint: " + name); }
                Map<Long, ChunkChange> changes = new HashMap<>();
                for (long key : changedKeys(branch.head, checkpoint.snapshot)) {
                    Chunk before = branch.head.chunks.getOrDefault(key, EMPTY);
                    Chunk after = checkpoint.snapshot.chunks.getOrDefault(key, EMPTY);
                    changes.put(key, compare(before, after));
                }
                var restore = commit(view, changes, "restore:" + name, "fast", true);
                setEnvironment(checkpoint.snapshot.environment);
                out.addProperty("checkpoint", name);
                out.addProperty("status", "completed");
                out.addProperty("tx_id", restore.id);
                out.addProperty("changed_blocks", restore.blocks);
            }
            case "undo", "redo" -> replay(request, out, branch, action.equals("undo"));
            default -> throw new IllegalArgumentException("Unknown history action: " + action);
        }
        historySummary().entrySet().forEach(field -> out.add(field.getKey(), field.getValue()));
        out.addProperty("world_revision", view.revision);
        return out;
    }

    private void replay(JsonObject request, JsonObject out, Branch branch, boolean undo) {
        int steps = integer(request, "steps", 1, 1, MAX_HISTORY);
        ArrayDeque<Change> source = undo ? branch.undo : branch.redo, target = undo ? branch.redo : branch.undo;
        Map<Long, Chunk> chunks = new HashMap<>(branch.head.chunks);
        Set<Long> touched = new HashSet<>();
        JsonArray labels = new JsonArray();
        int blocks = 0;
        while (steps-- > 0 && !source.isEmpty()) {
            Change change = source.removeFirst();
            Map<Long, ChunkChange> applied = new HashMap<>();
            for (var entry : change.chunks.entrySet()) {
                long key = entry.getKey();
                ChunkChange delta = entry.getValue();
                Chunk current = chunks.getOrDefault(key, EMPTY);
                Chunk expected = undo ? delta.after : delta.before;
                Chunk replacement = undo ? delta.before : delta.after;
                ChunkChange actual = current == expected ? new ChunkChange(current, replacement, delta.blocks, delta.biomes)
                        : overlay(current, expected, replacement);
                if (actual == null) { continue; }
                if (actual.after == EMPTY) { chunks.remove(key); } else { chunks.put(key, actual.after); }
                touched.add(key);
                blocks += actual.blocks;
                applied.put(key, undo ? new ChunkChange(actual.after, actual.before, actual.blocks, actual.biomes) : actual);
            }
            target.addFirst(new Change(change.id, change.label, change.mode, change.time, Map.copyOf(applied), change.blocks));
            labels.add(change.label);
        }
        if (!touched.isEmpty()) {
            branch.head = new Snapshot(Map.copyOf(chunks), branch.head.environment);
            publish(touched, undo ? "undo" : "redo");
        }
        out.addProperty("status", "completed");
        out.addProperty(undo ? "undone_transactions" : "redone_transactions", labels.size());
        out.addProperty(undo ? "restored_blocks" : "reapplied_blocks", blocks);
        out.addProperty("changed_blocks", blocks);
        out.add("labels", labels);
    }

    private ChunkChange overlay(Chunk current, Chunk expected, Chunk replacement) {
        MutableChunk edit = new MutableChunk(current);
        for (int section = 0; section < SECTION_COUNT; section++) {
            Section before = expected.section(section), after = replacement.section(section);
            if (before == after) { continue; }
            int low = MIN_Y + section * 16;
            for (int i = 0; i < 4096; i++) {
                char from = before.get(i), to = after.get(i);
                int x = i & 15, y = low + (i >> 8), z = (i >> 4) & 15;
                if (from != to && current.block(x, y, z) == from) { edit.set(x, y, z, to); }
            }
        }
        if (expected.biomes != replacement.biomes || expected.biomeMinY != replacement.biomeMinY
                || expected.biomeMaxY != replacement.biomeMaxY) {
            for (int i = 0; i < 256; i++) {
                int x = i & 15, z = i >> 4;
                int from = expected.biome(x, z), to = replacement.biome(x, z);
                int fromMinY = expected.biomeMinY(x, z), toMinY = replacement.biomeMinY(x, z);
                int fromMaxY = expected.biomeMaxY(x, z), toMaxY = replacement.biomeMaxY(x, z);
                if ((from != to || fromMinY != toMinY || fromMaxY != toMaxY) && current.biome(x, z) == from) {
                    edit.setBiome(x, z, (char) to, toMinY, toMaxY);
                }
            }
        }
        if (!expected.entities.equals(replacement.entities)) {
            Set<Integer> keys = new HashSet<>(expected.entities.keySet());
            keys.addAll(replacement.entities.keySet());
            for (int key : keys) {
                String before = expected.entities.get(key), after = replacement.entities.get(key);
                if (!Objects.equals(before, after) && Objects.equals(current.entities.get(key), before)) { edit.setNbt(key, after); }
            }
        }
        return edit.finish();
    }

    synchronized JsonObject historySummary() {
        JsonObject out = new JsonObject();
        out.addProperty("undo_depth", current().undo.size());
        out.addProperty("redo_depth", current().redo.size());
        out.addProperty("checkpoint_count", current().checkpoints.size());
        out.addProperty("max_history", MAX_HISTORY);
        return out;
    }

    private static JsonObject historyRow(Change change) {
        JsonObject out = new JsonObject();
        out.addProperty("tx_id", change.id);
        out.addProperty("label", change.label);
        out.addProperty("mode", change.mode);
        out.addProperty("timestamp_ms", change.time);
        out.addProperty("changed_blocks", change.blocks);
        return out;
    }

    private static ChunkChange compare(Chunk before, Chunk after) {
        int blocks = 0, biomes = 0;
        for (int section = 0; section < SECTION_COUNT; section++) {
            Section first = before.section(section), second = after.section(section);
            if (first == second) { continue; }
            if (first.blocks == null && second.blocks == null) {
                if (first.uniform != second.uniform) { blocks += 4096; }
                continue;
            }
            for (int i = 0; i < 4096; i++) {
                if (first.get(i) != second.get(i)) { blocks++; }
            }
        }
        if (before.biomes != after.biomes) {
            for (int i = 0; i < 256; i++) {
                if (before.biome(i & 15, i >> 4) != after.biome(i & 15, i >> 4)) { biomes++; }
            }
        }
        return new ChunkChange(before, after, blocks, biomes);
    }

    private static long countBlocks(Snapshot snapshot) {
        long count = 0;
        for (Chunk chunk : snapshot.chunks.values()) {
            for (int i = 0; i < SECTION_COUNT; i++) {
                Section section = chunk.section(i);
                if (section.blocks == null) {
                    if (section.uniform != 0) { count += 4096; }
                } else {
                    for (char id : section.blocks) { if (id != 0) { count++; } }
                }
            }
        }
        return count;
    }

    static Set<Long> changedKeys(Snapshot previous, Snapshot next) {
        if (previous.chunks == next.chunks) { return Set.of(); }
        Set<Long> changed = new HashSet<>(previous.chunks.keySet());
        changed.addAll(next.chunks.keySet());
        changed.removeIf(key -> previous.chunks.get(key) == next.chunks.get(key));
        return changed;
    }

    private void publish(Set<Long> changed, String kind) {
        long revision = Math.incrementExact(view.revision);
        Map<Long, Long> revisions = view.revisions;
        Set<Long> dirty = new HashSet<>();
        if (!changed.isEmpty()) {
            // 相邻区块共用边界面、角点 AO 和最大传播半径 14 格的方块光。
            for (long key : changed) {
                for (int dz = -1; dz <= 1; dz++) {
                    for (int dx = -1; dx <= 1; dx++) { dirty.add(chunkKey(chunkX(key) + dx, chunkZ(key) + dz)); }
                }
            }
            Map<Long, Long> next = new HashMap<>(revisions);
            dirty.forEach(key -> next.put(key, revision));
            revisions = Map.copyOf(next);
        }
        view = new View(current().head, revisions, revision, active, this);
        JsonObject out = new JsonObject();
        out.addProperty("world_revision", revision);
        out.addProperty("revision", revision);
        out.addProperty("branch", active);
        out.addProperty("active_branch", active);
        out.addProperty("kind", kind);
        out.addProperty("day_time", view.environment().time());
        out.add("environment", view.environment().json());
        JsonArray ids = new JsonArray();
        JsonArray dirtyWithRev = new JsonArray();
        dirty.stream().sorted().forEach(key -> {
            int cx = chunkX(key), cz = chunkZ(key);
            JsonArray id = new JsonArray(2);
            id.add(cx);
            id.add(cz);
            ids.add(id);
            JsonArray entry = new JsonArray(3);
            entry.add(cx);
            entry.add(cz);
            entry.add(revision);
            dirtyWithRev.add(entry);
        });
        out.add("chunks", ids);
        out.add("dirty_chunks", dirtyWithRev);
        events.accept(out);
    }

    private Branch current() { return branches.get(active); }

    private Branch namedBranch(String name) {
        Branch branch = branches.get(name);
        if (branch == null) { throw new IllegalArgumentException("Unknown branch: " + name); }
        return branch;
    }

    static String name(com.google.gson.JsonElement raw) {
        String name = string(raw, "name").trim();
        if (name.isEmpty() || name.length() > 128 || name.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Name must contain 1 to 128 printable characters");
        }
        return name;
    }

    private static final class Palette<T> {
        private final Map<String, Character> ids = new ConcurrentHashMap<>();
        private final Object[] entries = new Object[Character.MAX_VALUE + 1];

        char id(String name, java.util.function.Supplier<T> supplier) {
            Character index = ids.get(name);
            return index == null ? add(name, supplier) : index;
        }

        private synchronized char add(String name, java.util.function.Supplier<T> supplier) {
            Character existing = ids.get(name);
            if (existing != null) { return existing; }
            int size = ids.size();
            if (size == entries.length) { throw new IllegalArgumentException("World palette is full"); }
            entries[size] = supplier.get();
            ids.put(name, (char) size);
            return (char) size;
        }

        @SuppressWarnings("unchecked")
        T get(int index) {
            return (T) entries[index];
        }
    }
}
