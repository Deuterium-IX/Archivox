package cc.deuterium.archivox;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.core.registries.Registries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.LanternBlock;
import net.minecraft.world.level.block.LeavesBlock;
import net.minecraft.world.level.block.SupportType;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.storage.LevelResource;

/** A write-ahead journal plus compare-and-set checks on both forward and reverse passes. */
final class Edit {
    private static final int BATCH = 256;
    private static final long PAUSE_BUDGET = Duration.ofSeconds(60).toNanos();
    private static final long REQUEST_BUDGET = Duration.ofSeconds(90).toNanos();
    private static final int FLAGS = Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE | Block.UPDATE_SUPPRESS_DROPS;
    private static final Pattern ALLOWED = Pattern.compile("minecraft:(?:"
            + "air|stone|grass_block|dirt|coarse_dirt|cobblestone|mossy_cobblestone|smooth_stone|"
            + "stone_bricks|mossy_stone_bricks|cracked_stone_bricks|chiseled_stone_bricks|bricks|"
            + "deepslate|cobbled_deepslate|polished_deepslate|deepslate_bricks|deepslate_tiles|"
            + "sandstone|red_sandstone|smooth_sandstone|quartz_block|smooth_quartz|quartz_pillar|"
            + "glass|tinted_glass|terracotta|clay|glowstone|sea_lantern|iron_block|gold_block|"
            + "glass_pane|chain|lantern|soul_lantern|iron_bars|bookshelf|"
            + "crafting_table|cartography_table|smithing_table|loom|stonecutter|grindstone|"
            + "flower_pot|potted_(?:bamboo|fern|poppy|azure_bluet|pink_tulip|cherry_sapling|oxeye_daisy)|"
            + "(?:stone|stone_brick|mossy_stone_brick|deepslate_tile|deepslate_brick|polished_deepslate|"
            + "cobbled_deepslate|quartz|smooth_quartz|brick|cobblestone|sandstone|smooth_sandstone)_(?:slab|stairs)|"
            + "(?:oak|dark_oak|spruce|birch|jungle|acacia|mangrove|cherry)_(?:log|planks|wood|stairs|slab|fence|leaves)|"
            + "(?:white|light_gray|gray|black|red|orange|yellow|lime|green|cyan|light_blue|blue|"
            + "purple|magenta|pink|brown)_(?:concrete|wool|carpet|terracotta|stained_glass|stained_glass_pane))");
    record Change(BlockPos pos, BlockState before, BlockState after) {}

    // Exact ids only. Do not admit arbitrary blocks from a whole mod namespace.
    private static final Set<String> DECORATION = Set.of(
        "yuushya:black_bricks", "yuushya:dark_square_bricks", "yuushya:embbed_dark_bricks",
        "yuushya:embbed_marble_bricks", "yuushya:gray_tile", "yuushya:marble_bricks_0",
        "yuushya:pale_bricks", "mcwpaths:blackstone_diamond_paving", "mcwpaths:cobbled_deepslate_honeycomb_paving");

    static List<String> installedDecorations() {
        return DECORATION.stream().filter(id -> BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse(id))
                .map(block -> {
                    BlockState state = block.defaultBlockState();
                    return state.getProperties().isEmpty() && !state.hasBlockEntity()
                        && state.getFluidState().isEmpty() && !state.isRandomlyTicking();
                }).orElse(false)).sorted().toList();
    }

    // Admit base-class cubes and specific stateless decorative families only.
    // Registration, item, collision, fluid and tick checks remain authoritative.
    private static final class Registered {
        static final Set<String> cubes = simpleCubes();
        static final List<String> supported = supported();
        private static Set<String> simpleCubes() {
            var ids = new HashSet<String>();
            for (var block : BuiltInRegistries.BLOCK) {
                var id = BuiltInRegistries.BLOCK.getKey(block);
                String name = id.getPath();
                String type = block.getClass().getName();
                boolean paving = id.getNamespace().equals("mcwpaths") && name.endsWith("_paving")
                        && type.equals("com.mcwpaths.kikoz.objects.PathBlock");
                boolean permitted = switch (id.getNamespace()) {
                    case "minecraft" -> block.getClass() == Block.class && name.matches(
                        "(polished_)?(granite|diorite|andesite|blackstone|tuff)|bamboo_(planks|mosaic)|"
                        + "(chiseled|cut)_(red_)?sandstone|prismarine(_bricks)?|dark_prismarine|"
                        + "end_stone(_bricks)?|purpur_block|nether_bricks|red_nether_bricks|mud_bricks|"
                        + "packed_mud|calcite|dripstone_block|tuff_bricks|basalt|smooth_basalt");
                    case "cluttered" -> block.getClass() == Block.class || type.equals("net.redchujelly.cluttered.block.custom.CustomWoodBlock")
                        || type.equals("net.redchujelly.cluttered.block.custom.CustomGlassBlock");
                    case "yuushya" -> block.getClass() == Block.class || type.equals("com.yuushya.block.YuushyaBlockFactory$BlockWithClassTypeNormal")
                        && name.matches("asphalt(_pbr)?|.*(framed_planks|framed_raw_wood_[ab]|bricks|marble|tile|tiles|paving|planks)(_[0-9]+)?");
                    default -> block.getClass() == Block.class || paving;
                };
                if (!permitted) continue;
                var state = block.defaultBlockState();
                var world = net.minecraft.world.level.EmptyBlockGetter.INSTANCE;
                if (state.getProperties().isEmpty() && !state.hasBlockEntity() && !state.isRandomlyTicking()
                        && !state.isAir() && !state.isSignalSource() && !state.canBeReplaced()
                        && state.getFluidState().isEmpty() && state.getDestroySpeed(world, BlockPos.ZERO) >= 0
                        && (paving || state.isCollisionShapeFullBlock(world, BlockPos.ZERO))
                        && block.asItem() instanceof net.minecraft.world.item.BlockItem item && item.getBlock() == block) {
                    ids.add(id.toString());
                }
            }
            return Set.copyOf(ids);
        }
        private static List<String> supported() {
            var all = new HashSet<>(cubes);
            all.addAll(installedDecorations());
            all.addAll(ModDetails.installed());
            for (var key : BuiltInRegistries.BLOCK.keySet()) {
                if (ALLOWED.matcher(key.toString()).matches() && !key.getPath().equals("air")) all.add(key.toString());
            }
            return all.stream().sorted().toList();
        }
    }

    static List<String> supportedMaterials() { return Registered.supported; }
    private final MaterialPolicy policy;
    private final UUID id;
    private final Region region;
    private final ProtectedBoxes protectedBoxes;
    private final TerrainGuard terrain;
    private final String owner;
    private final int batch;
    private final long started = System.nanoTime();
    private long pauseStarted;
    private long pausedNanos;
    private boolean paused;
    private boolean abortRequested;
    private final ServerLevel level;
    private final boolean undo;
    private final boolean validateOnly;
    private final Path journal;
    private final JsonObject plan;
    private final JsonArray rows;
    private final List<Change> changes = new ArrayList<>();
    private final Set<BlockPos> seen = new HashSet<>();
    private final Map<String, BlockState> palette = new HashMap<>();
    private final Map<String, ModDetails.Cover> covers = new HashMap<>();
    private final Map<BlockPos, ModDetails.Cover> frames = new HashMap<>();
    private final List<Change> pendingFences = new ArrayList<>();
    private int checked;
    private int applied;
    private Exception failure;
    private int skipped;

    private final UUID mapActor;
    private final String snapshot;
    private final ConstructionAnimation animation;
    private boolean journalCreated;

    String animation() { return animation.mode(); }
    JsonObject historyPlan() { return plan; }
    String historyId() { return id.toString(); }

    Edit(MinecraftServer server, JsonObject request, String route, UUID actor, String snapshot) throws IOException {
        this.mapActor = actor;
        this.snapshot = snapshot;
        undo = route.equals("/undo");
        validateOnly = route.equals("/validate");
        owner = request.has("wishOwner") ? request.get("wishOwner").getAsString() : "console";
        batch = request.has("blocksPerTick") ? request.get("blocksPerTick").getAsBigDecimal().intValueExact() : BATCH;
        if (batch < 64 || batch > BATCH) throw new IllegalArgumentException("blocksPerTick must be 64..256");
        UUID policyOwner = actor != null ? actor : owner.equals("console") ? null : UUID.fromString(owner);
        policy = undo || policyOwner == null ? null : MaterialPolicy.read(server.getWorldPath(LevelResource.ROOT), policyOwner);
        id = undo || request.has("id") ? UUID.fromString(request.get("id").getAsString()) : UUID.randomUUID();
        Path directory = server.getWorldPath(LevelResource.ROOT).resolve("archivox-history");
        Files.createDirectories(directory);
        journal = directory.resolve(id + ".json");
        if (!undo && (Files.exists(journal.resolveSibling(id + ".undone.json"))
                || Files.exists(journal.resolveSibling(id + ".interrupted.json")))) {
            throw new IllegalArgumentException("Previously used build id");
        }
        if (undo && !Files.isRegularFile(journal)) throw new IllegalArgumentException("Unknown or already undone id");
        plan = undo ? JsonParser.parseString(Files.readString(journal)).getAsJsonObject() : request;
        if (undo && request.has("wishOwner") && !request.get("wishOwner").equals(plan.get("wishOwner"))) {
            throw new IllegalArgumentException("This build belongs to a different player");
        }
        region = Region.parse(server, plan);
        protectedBoxes = new ProtectedBoxes(region);
        level = region.level();
        terrain = !undo && Wishes.terrainFlag(plan) ? new TerrainGuard(region) : null;
        rows = plan.getAsJsonArray("changes");
        if (rows.isEmpty() || rows.size() > Region.MAX_CHANGES) throw new IllegalArgumentException("Expected 1.." + Region.MAX_CHANGES + " changes");
        String mode = request.has("animation") ? request.get("animation").getAsString()
                : snapshot == null ? "fast" : "dynamic";
        animation = new ConstructionAnimation(level, id, mode, rows.size(), batch);
        if (!undo && !validateOnly) plan.addProperty("animation", animation.mode());
    }

    // Called from command handlers on the server thread. No HTTP round-trip is needed
    // while the single HTTP worker is waiting for this edit to finish.
    String control(String actor, String action) {
        if (validateOnly || !owner.equals(actor)) throw new IllegalArgumentException("没有你正在执行的施工或撤销任务。");
        long now = System.nanoTime();
        if (failure != null || abortRequested) return "正在回滚，剩余 " + applied + " 格。";
        switch (action) {
            case "pause" -> {
                if (!paused) {
                    paused = true;
                    pauseStarted = now;
                    animation.clear();
                }
            }
            case "resume" -> {
                if (paused) {
                    pausedNanos += now - pauseStarted;
                    paused = false;
                }
            }
            case "abort" -> {
                abortRequested = true;
                return "已请求中止，将回滚已修改的 " + applied + " 格。";
            }
            case "progress" -> {}
            default -> throw new IllegalArgumentException("Unknown control");
        }
        String state = checked < rows.size() ? "校验 " + checked : (undo ? "撤销 " : "施工 ") + applied;
        long remaining = Math.max(0, PAUSE_BUDGET - pausedNanos - (paused ? now - pauseStarted : 0));
        return state + "/" + rows.size() + " 格" + (paused ? "，已暂停，剩余 " + Duration.ofNanos(remaining).toSeconds() + " 秒。" : animation.status() + "。");
    }

    Object advance() throws IOException {
        if (failure != null) {
            rollback(BATCH);
            if (applied > 0) return null;
            throw new IllegalStateException(failure.getMessage() + "; rollback skipped " + skipped + " cells, id " + id);
        }
        if (abortRequested) throw new IllegalStateException("Aborted by owner");
        long now = System.nanoTime();
        if (pausedNanos + (paused ? now - pauseStarted : 0) >= PAUSE_BUDGET) {
            throw new IllegalStateException("Pause exceeded 60 seconds");
        }
        if (now - started >= REQUEST_BUDGET) throw new IllegalStateException("Edit deadline exceeded" + animation.status());
        if (!owner.equals("console")) {
            var player = level.getServer().getPlayerList().getPlayer(UUID.fromString(owner));
            if (player == null || player.level() != level || !Wishes.allowed(player.createCommandSourceStack())) {
                throw new IllegalStateException("Owner offline, changed dimension or lost permission");
            }
        }
        if (paused) return null;
        region.checkBorder();
        if (checked < rows.size()) {
            int end = Math.min(checked + (terrain == null ? 2048 : 512), rows.size());
            for (; checked < end; checked++) validate(rows.get(checked).getAsJsonArray());
            if (checked < rows.size()) return null;
            // The adjacent covered panel may come later in the journal.
            for (Change fence : pendingFences) checkCurrent(fence.pos(), fence.before());
            if (terrain != null) terrain.finish();
            orderAndCheckLanterns();
            if (validateOnly) return Map.of("valid", true, "count", changes.size());
            // Replay the original staging even when undo uses a different speed.
            // Terrain columns keep the exact order checked by TerrainGuard.
            if (plan.has("animation") && !"fast".equals(plan.get("animation").getAsString()) && !Wishes.terrainFlag(plan)) {
                ConstructionAnimation.stage(changes, undo);
            }
            if (undo) java.util.Collections.reverse(changes);
            if (!undo) {
                Files.writeString(journal, ArchivoxBridge.JSON.toJson(plan), StandardOpenOption.CREATE_NEW);
                journalCreated = true;
            }
            ArchivoxBridge.LOG.info("Archivox {} {} starting ({} changes)", undo ? "undo" : "build", id, changes.size());
        }
        int end = animation.advance(applied, changes, undo);
        while (applied < end) {
            Change change = changes.get(applied);
            checkLock(change.pos());
            checkCurrent(change.pos(), change.before());
            if (terrain != null) terrain.beforeWrite(change.pos());
            if (change.after().isAir()) checkFooting(change.pos());
            if (change.after().getBlock() instanceof LanternBlock && !change.after().canSurvive(level,change.pos())) {
                throw new IllegalStateException("Missing lantern support at " + change.pos().toShortString());
            }
            applied++;
            if (!write(change.pos(), change.after(), change.before(), true)) {
                throw new IllegalStateException("Write failed at " + change.pos().toShortString());
            }
        }
        animation.committed(changes, undo, applied);
        if (applied < changes.size()) return null;
        if (undo) Files.move(journal, journal.resolveSibling(id + ".undone.json"));
        ArchivoxBridge.LOG.info("Archivox {} completed {}", id, animation.stats());
        return Map.of("id", id.toString(), "count", applied);
    }

    boolean touches(Map<String,Object> snapshot) {
        if (!level.dimension().location().toString().equals(snapshot.get("dimension"))) return false;
        int[] lo = (int[]) snapshot.get("min"), hi = (int[]) snapshot.get("max");
        if (region.max().getX() < lo[0] || region.min().getX() > hi[0]
                || region.max().getY() < lo[1] || region.min().getY() > hi[1]
                || region.max().getZ() < lo[2] || region.min().getZ() > hi[2]) return false;
        for (Change change : changes) {
            BlockPos p = change.pos();
            if (p.getX() >= lo[0] && p.getX() <= hi[0] && p.getY() >= lo[1] && p.getY() <= hi[1]
                    && p.getZ() >= lo[2] && p.getZ() <= hi[2]) return true;
        }
        return false;
    }

    private void checkLock(BlockPos pos) {
        if (validateOnly && mapActor == null) return;
        String dimension = level.dimension().location().toString();
        if (mapActor == null) RegionLocks.check(owner, dimension, pos);
        else RegionLocks.requireHeld(mapActor, dimension, pos, snapshot);
    }

    private void validate(JsonArray row) {
        if (row.size() != 5) throw new IllegalArgumentException("Expected [x,y,z,expected,new]");
        BlockPos pos = Region.position(row);
        if (!region.contains(pos)) throw new IllegalArgumentException("Outside selection: " + pos.toShortString());
        checkLock(pos);
        protectedBoxes.check(pos);
        if (!seen.add(pos)) throw new IllegalArgumentException("Duplicate position: " + pos.toShortString());
        String expected = row.get(3).getAsString(), target = row.get(4).getAsString();
        if (policy != null) policy.check(target);
        if (expected.startsWith("framedblocks:")) throw new IllegalArgumentException("Existing frames are protected");
        BlockState before = palette.computeIfAbsent(undo ? target : expected, this::parse);
        BlockState after = palette.computeIfAbsent(undo ? expected : target, this::parse);
        if (covers.containsKey(target)) {
            if (!(undo ? after : before).is(Blocks.AIR)) throw new IllegalArgumentException("Frames require air");
            frames.put(pos, covers.get(target));
        }
        if (!undo && terrain == null && !before.is(Blocks.AIR)) {
            throw new IllegalArgumentException("Only placement into air is allowed at " + pos.toShortString());
        }
        if (before == after) throw new IllegalArgumentException("No-op at " + pos.toShortString());
        if (undo && before.getBlock() instanceof net.minecraft.world.level.block.FenceBlock
                && level.hasChunkAt(pos) && level.getBlockState(pos) != before) {
            pendingFences.add(new Change(pos, before, after));
        } else checkCurrent(pos, before);
        if (terrain != null) terrain.accept(pos,before,after);
        if (after.isAir()) checkFooting(pos);
        changes.add(new Change(pos, before, after));
    }

    // Validate the final arrangement, including support added later in the same batch.
    // Use the same order on both passes so undo removes fragile parts first.
    private void orderAndCheckLanterns() {
        if (changes.stream().noneMatch(c -> (undo ? c.before() : c.after()).getBlock() instanceof LanternBlock)) return;
        if (!undo) {
            var planned = new HashMap<BlockPos, BlockState>();
            for (Change c : changes) planned.put(c.pos(),c.after());
            for (Change c : changes) {
                if (!(c.after().getBlock() instanceof LanternBlock)) continue;
                boolean hanging = c.after().getValue(LanternBlock.HANGING);
                BlockPos support = hanging ? c.pos().above() : c.pos().below();
                BlockState block = planned.get(support);
                if (block == null) block = level.getBlockState(support);
                if (!block.isFaceSturdy(level,support,hanging ? Direction.DOWN : Direction.UP,SupportType.CENTER)) {
                    throw new IllegalArgumentException("Missing lantern support at " + c.pos().toShortString());
                }
            }
        }
        changes.sort(java.util.Comparator.comparing(c ->
                (undo ? c.before() : c.after()).getBlock() instanceof LanternBlock));
    }

    private BlockState parse(String name) {
        if (name.length() > 128) throw new IllegalArgumentException("State too long");
        boolean furniture = ModDetails.furniture(name);
        boolean tile = ModDetails.tile(name);
        boolean frame = name.startsWith("framedblocks:");
        boolean decoration = DECORATION.contains(name) || Registered.cubes.contains(name);
        if (!decoration && !furniture && !tile && !frame && !ALLOWED.matcher(name.split("\\[", 2)[0]).matches()) {
            throw new IllegalArgumentException("Protected or unsupported material: " + name);
        }
        try {
            StringReader reader = new StringReader(frame ? covers.computeIfAbsent(name, ModDetails::parse).vanillaState() : name);
            BlockState state = BlockStateParser.parseForBlock(level.registryAccess().lookupOrThrow(Registries.BLOCK),
                    reader, false).blockState();
            if (reader.canRead() || state.hasBlockEntity() != frame || !state.getFluidState().isEmpty()
                    || ((furniture || frame || tile) && state.isRandomlyTicking())
                    || (tile && !Region.describe(state).equals(name))
                    || (decoration && (!state.getProperties().isEmpty() || state.isRandomlyTicking()))
                    || (state.getBlock() instanceof LeavesBlock && !state.getValue(LeavesBlock.PERSISTENT))) {
                throw new IllegalArgumentException("Forbidden state: " + name);
            }
            return state;
        } catch (CommandSyntaxException ex) {
            throw new IllegalArgumentException("Invalid block state: " + name);
        }
    }

    private boolean write(BlockPos pos, BlockState next, BlockState previous, boolean forward) {
        if (!level.setBlock(pos, next, FLAGS)) return false;
        if (!next.hasBlockEntity()) {
            var actual = level.getBlockState(pos);
            return actual == next || (ModDetails.tileConnection(next, actual) && level.getBlockEntity(pos) == null);
        }
        try {
            frames.get(pos).apply(level, pos);
            return true;
        } catch (RuntimeException ex) {
            // Nothing else can edit this cell between the two synchronous steps.
            if (level.getBlockState(pos).is(next.getBlock()) && level.setBlock(pos, previous, FLAGS) && forward) applied--;
            throw ex;
        }
    }

    // Applying a FramedBlocks cover can connect a neighbouring fence despite
    // UPDATE_KNOWN_SHAPE. Accept only added connections to flush panels in
    // this very edit. The panel itself must pass its full cover check.
    private boolean panelConnection(BlockPos pos, BlockState expected, BlockState actual) {
        if (!(expected.getBlock() instanceof net.minecraft.world.level.block.FenceBlock)
                || !actual.is(expected.getBlock()) || frames.isEmpty()) return false;
        for (var side : net.minecraft.world.level.block.PipeBlock.PROPERTY_BY_DIRECTION.entrySet()) {
            var dir = side.getKey();
            var key = side.getValue();
            if (!dir.getAxis().isHorizontal() || expected.getValue(key) || !actual.getValue(key)) continue;
            var panel = frames.get(pos.relative(dir));
            if (panel == null || !panel.wire().startsWith("framedblocks:framed_panel[")
                    || !panel.wire().endsWith(",facing=" + dir.getOpposite() + "]")) return false;
            expected = expected.setValue(key, true);
        }
        return expected == actual;
    }

    private void checkCurrent(BlockPos pos, BlockState expected) {
        checkCurrent(pos, expected, undo);
    }

    private void checkCurrent(BlockPos pos, BlockState expected, boolean reversing) {
        if (!level.hasChunkAt(pos)) throw new IllegalStateException("Chunk unloaded at " + pos.toShortString());
        BlockState actual = level.getBlockState(pos);
        if (reversing && actual != expected && ModDetails.tileConnection(expected, actual) && level.getBlockEntity(pos) == null) return;
        if ((undo || failure != null) && actual != expected && panelConnection(pos, expected, actual)) return;
        if (expected.hasBlockEntity() && actual.is(expected.getBlock()) && frames.containsKey(pos)
                && frames.get(pos).wire().equals(ModDetails.read(level, pos, actual))) return;
        if (actual != expected || actual.hasBlockEntity() || level.getBlockEntity(pos) != null) {
            throw new IllegalStateException("Conflict at " + pos.toShortString() + ": found " + Region.describe(actual));
        }
        if (expected.isAir() && !level.getEntitiesOfClass(LivingEntity.class, new AABB(pos),
                entity -> entity.isAlive() && !entity.isSpectator()).isEmpty()) {
            throw new IllegalStateException("Occupied by living entity at " + pos.toShortString());
        }
    }

    private void checkFooting(BlockPos pos) {
        if (!level.getEntitiesOfClass(LivingEntity.class, new AABB(pos.above()),
                entity -> entity.isAlive() && !entity.isSpectator()).isEmpty()) {
            throw new IllegalStateException("Living entity above excavation at " + pos.toShortString());
        }
    }

    boolean beginRollback(Exception ex) {
        animation.clear();
        if (failure != null) return false;
        if (applied == 0) {
            if (journalCreated) rollback(0);
            return false;
        }
        failure = ex;
        ArchivoxBridge.LOG.warn("Archivox {} interrupted, reverting {} edits", id, applied, ex);
        return true;
    }

    void abort() {
        animation.clear();
        rollback(Integer.MAX_VALUE);
    }

    private void rollback(int limit) {
        while (applied > 0 && limit-- > 0) {
            Change change = changes.get(--applied);
            try {
                checkCurrent(change.pos(), change.after(), true);
                if (change.before().isAir()) checkFooting(change.pos());
                if (!write(change.pos(), change.before(), change.after(), false)) {
                    skipped++;
                    ArchivoxBridge.LOG.warn("Rollback {} skipped {}", id, change.pos().toShortString());
                }
            } catch (RuntimeException ex) {
                // A player change or an unloaded chunk is always safer left untouched.
                skipped++;
                ArchivoxBridge.LOG.warn("Rollback {} skipped {}: {}", id, change.pos().toShortString(), ex.getMessage());
            }
        }
        if (applied == 0) {
            ArchivoxBridge.LOG.warn("Archivox {} rollback skipped {} cells", id, skipped);
            if (journalCreated && Files.exists(journal)) {
                try {
                    Files.move(journal, journal.resolveSibling(id + ".interrupted.json"));
                } catch (IOException ex) {
                    ArchivoxBridge.LOG.error("Cannot mark journal {} interrupted", id, ex);
                }
            }
        }
    }
}
