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
import net.minecraft.core.registries.Registries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.storage.LevelResource;

/** A write-ahead journal plus compare-and-set checks on both forward and reverse passes. */
final class Edit {
    private static final int BATCH = 256;
    private static final int FLAGS = Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE | Block.UPDATE_SUPPRESS_DROPS;
    private static final Pattern ALLOWED = Pattern.compile("minecraft:(?:"
            + "air|stone|grass_block|dirt|coarse_dirt|cobblestone|mossy_cobblestone|smooth_stone|"
            + "stone_bricks|mossy_stone_bricks|cracked_stone_bricks|chiseled_stone_bricks|bricks|"
            + "deepslate|cobbled_deepslate|polished_deepslate|deepslate_bricks|deepslate_tiles|"
            + "sandstone|red_sandstone|smooth_sandstone|quartz_block|smooth_quartz|quartz_pillar|"
            + "glass|tinted_glass|terracotta|clay|glowstone|sea_lantern|iron_block|gold_block|"
            + "(?:oak|dark_oak|spruce|birch|jungle|acacia|mangrove|cherry)_(?:log|planks|wood)|"
            + "(?:white|light_gray|gray|black|red|orange|yellow|lime|green|cyan|light_blue|blue|"
            + "purple|magenta|pink|brown)_(?:concrete|wool|terracotta|stained_glass))");
    private record Change(BlockPos pos, BlockState before, BlockState after) {}

    private final UUID id;
    private final Region region;
    private final ServerLevel level;
    private final boolean undo;
    private final boolean validateOnly;
    private final Path journal;
    private final JsonObject plan;
    private final JsonArray rows;
    private final List<Change> changes = new ArrayList<>();
    private final Set<BlockPos> seen = new HashSet<>();
    private final Map<String, BlockState> palette = new HashMap<>();
    private int checked;
    private int applied;
    private Exception failure;
    private int skipped;

    Edit(MinecraftServer server, JsonObject request, String route) throws IOException {
        undo = route.equals("/undo");
        validateOnly = route.equals("/validate");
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
        level = region.level();
        rows = plan.getAsJsonArray("changes");
        if (rows.isEmpty() || rows.size() > 32_768) throw new IllegalArgumentException("Expected 1..32768 changes");
    }

    Object advance() throws IOException {
        if (failure != null) {
            rollback(BATCH);
            if (applied > 0) return null;
            throw new IllegalStateException(failure.getMessage() + "; rollback skipped " + skipped + " cells, id " + id);
        }
        region.checkBorder();
        if (checked < rows.size()) {
            int end = Math.min(checked + 2048, rows.size());
            for (; checked < end; checked++) validate(rows.get(checked).getAsJsonArray());
            if (checked < rows.size()) return null;
            if (validateOnly) return Map.of("valid", true, "count", changes.size());
            if (!undo) {
                Files.writeString(journal, ArchivoxBridge.JSON.toJson(plan), StandardOpenOption.CREATE_NEW);
            }
            ArchivoxBridge.LOG.info("Archivox {} {} starting ({} changes)", undo ? "undo" : "build", id, changes.size());
        }
        int end = Math.min(applied + BATCH, changes.size());
        while (applied < end) {
            Change change = changes.get(applied);
            checkCurrent(change.pos(), change.before());
            applied++;
            if (!level.setBlock(change.pos(), change.after(), FLAGS) || level.getBlockState(change.pos()) != change.after()) {
                throw new IllegalStateException("Write failed at " + change.pos().toShortString());
            }
        }
        if (applied < changes.size()) return null;
        if (undo) Files.move(journal, journal.resolveSibling(id + ".undone.json"));
        ArchivoxBridge.LOG.info("Archivox {} completed", id);
        return Map.of("id", id.toString(), "count", applied);
    }

    private void validate(JsonArray row) {
        if (row.size() != 5) throw new IllegalArgumentException("Expected [x,y,z,expected,new]");
        BlockPos pos = Region.position(row);
        if (!region.contains(pos)) throw new IllegalArgumentException("Outside selection: " + pos.toShortString());
        if (!seen.add(pos)) throw new IllegalArgumentException("Duplicate position: " + pos.toShortString());
        BlockState before = palette.computeIfAbsent(row.get(undo ? 4 : 3).getAsString(), this::parse);
        BlockState after = palette.computeIfAbsent(row.get(undo ? 3 : 4).getAsString(), this::parse);
        if (!undo && !before.is(Blocks.AIR)) {
            throw new IllegalArgumentException("Only placement into air is allowed at " + pos.toShortString());
        }
        if (before == after) throw new IllegalArgumentException("No-op at " + pos.toShortString());
        checkCurrent(pos, before);
        changes.add(new Change(pos, before, after));
    }

    private BlockState parse(String name) {
        if (name.length() > 128 || !ALLOWED.matcher(name.split("\\[", 2)[0]).matches()) {
            throw new IllegalArgumentException("Protected or unsupported material: " + name);
        }
        try {
            StringReader reader = new StringReader(name);
            BlockState state = BlockStateParser.parseForBlock(level.registryAccess().lookupOrThrow(Registries.BLOCK),
                    reader, false).blockState();
            if (reader.canRead() || state.hasBlockEntity()) throw new IllegalArgumentException("Forbidden state: " + name);
            return state;
        } catch (CommandSyntaxException ex) {
            throw new IllegalArgumentException("Invalid block state: " + name);
        }
    }

    private void checkCurrent(BlockPos pos, BlockState expected) {
        if (!level.hasChunkAt(pos)) throw new IllegalStateException("Chunk unloaded at " + pos.toShortString());
        BlockState actual = level.getBlockState(pos);
        if (actual != expected || actual.hasBlockEntity() || level.getBlockEntity(pos) != null) {
            throw new IllegalStateException("Conflict at " + pos.toShortString() + ": found " + Region.describe(actual));
        }
        if (expected.isAir() && !level.getEntitiesOfClass(LivingEntity.class, new AABB(pos),
                entity -> entity.isAlive() && !entity.isSpectator()).isEmpty()) {
            throw new IllegalStateException("Occupied by living entity at " + pos.toShortString());
        }
    }

    boolean beginRollback(Exception ex) {
        if (failure != null || applied == 0) return false;
        failure = ex;
        ArchivoxBridge.LOG.warn("Archivox {} interrupted, reverting {} edits", id, applied, ex);
        return true;
    }

    void abort() {
        rollback(Integer.MAX_VALUE);
    }

    private void rollback(int limit) {
        while (applied > 0 && limit-- > 0) {
            Change change = changes.get(--applied);
            try {
                checkCurrent(change.pos(), change.after());
                if (!level.setBlock(change.pos(), change.before(), FLAGS)) {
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
            if (!undo && Files.exists(journal)) {
                try {
                    Files.move(journal, journal.resolveSibling(id + ".interrupted.json"));
                } catch (IOException ex) {
                    ArchivoxBridge.LOG.error("Cannot mark journal {} interrupted", id, ex);
                }
            }
        }
    }
}
