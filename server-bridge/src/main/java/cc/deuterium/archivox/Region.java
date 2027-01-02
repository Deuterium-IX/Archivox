package cc.deuterium.archivox;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.tags.BlockTags;
import net.minecraft.world.level.block.BushBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.Heightmap;

record Region(ServerLevel level, BlockPos min, BlockPos max) {
    static final int MAX_CELLS = 2_097_152;
    static final int MAX_CHANGES = 98_304;
    static Region parse(MinecraftServer server, JsonObject input) {
        return parse(server, input, false);
    }

    static Region parse(MinecraftServer server, JsonObject input, boolean surfaceOnly) {
        var dimension = ResourceLocation.parse(input.get("dimension").getAsString());
        var level = server.getLevel(ResourceKey.create(Registries.DIMENSION, dimension));
        if (level == null) throw new IllegalArgumentException("Unknown dimension");
        BlockPos min = corner(input.getAsJsonArray("min"));
        BlockPos max = corner(input.getAsJsonArray("max"));
        Region region = new Region(level, min, max);
        if (!region.contains(min) || !level.isInWorldBounds(min) || !level.isInWorldBounds(max)) {
            throw new IllegalArgumentException("Invalid selection bounds");
        }
        int x0 = min.getX() >> 4, z0 = min.getZ() >> 4;
        int x1 = max.getX() >> 4, z1 = max.getZ() >> 4;
        if ((long) (x1 - x0 + 1) * (z1 - z0 + 1) > 128) {
            throw new IllegalArgumentException("Selection overlaps more than 128 chunks");
        }
        if (!surfaceOnly && region.volume() > MAX_CELLS) {
            throw new IllegalArgumentException("Limit is " + MAX_CELLS + " cells; use /surface for landscape scouting");
        }
        region.checkBorder();
        for (int x = x0; x <= x1; x++) {
            for (int z = z0; z <= z1; z++) {
                if (!level.getChunkSource().hasChunk(x, z)) {
                    throw new IllegalArgumentException("Chunk not loaded: " + x + "," + z);
                }
            }
        }
        return region;
    }

    private static BlockPos corner(JsonArray point) {
        if (point.size() != 3) throw new IllegalArgumentException("Expected [x,y,z]");
        return position(point);
    }

    static BlockPos position(JsonArray point) {
        return new BlockPos(integer(point.get(0)), integer(point.get(1)), integer(point.get(2)));
    }

    private static int integer(JsonElement value) {
        if (!value.getAsJsonPrimitive().isNumber()) throw new IllegalArgumentException("Expected integer");
        return value.getAsBigDecimal().intValueExact();
    }

    boolean contains(BlockPos pos) {
        return pos.getX() >= min.getX() && pos.getX() <= max.getX()
                && pos.getY() >= min.getY() && pos.getY() <= max.getY()
                && pos.getZ() >= min.getZ() && pos.getZ() <= max.getZ();
    }

    void checkBorder() {
        var border = level.getWorldBorder();
        if (!border.isWithinBounds(min) || !border.isWithinBounds(max)) {
            throw new IllegalArgumentException("Selection crosses world border");
        }
    }

    private long volume() {
        return (long) (max.getX() - min.getX() + 1) * (max.getY() - min.getY() + 1)
                * (max.getZ() - min.getZ() + 1);
    }

    static String describe(BlockState state) {
        return BlockStateParser.serialize(state);
    }

    static final class Scan {
        private final Region area;
        private final List<Object[]> blocks = new ArrayList<>();
        private final List<Object[]> obstructions = new ArrayList<>();
        private final boolean surfaceOnly;
        private final Map<BlockState, String> names = new HashMap<>();
        private int cursor;

        Scan(Region area, boolean surfaceOnly) {
            this.area = area;
            this.surfaceOnly = surfaceOnly;
        }

        private Object[] row(BlockPos pos, BlockState state) {
            String name = state.hasBlockEntity() ? ModDetails.read(area.level, pos, state) : null;
            if (name == null) name = names.computeIfAbsent(state, s -> ModDetails.furnitureName(s, describe(s)));
            return new Object[]{pos.getX(), pos.getY(), pos.getZ(), name};
        }

        // At most one terrain/building and one vegetation sample per column.
        // These data are for scouting only. Writes always use full-state CAS.
        private Object surface(int width, int depth) {
            int budget = 32768;
            var pos = new BlockPos.MutableBlockPos();
            while (cursor < width*depth && budget > 0) {
                int x = area.min.getX() + cursor % width;
                int z = area.min.getZ() + cursor / width;
                pos.set(x, area.min.getY(), z);
                if (!area.level.hasChunkAt(pos)) throw new IllegalStateException("Chunk unloaded during surface scan");
                int y = Math.min(area.max.getY(), area.level.getHeight(Heightmap.Types.WORLD_SURFACE, x, z) - 1);
                boolean obstructed = false;
                for (; y >= area.min.getY(); y--) {
                    budget--;
                    pos.setY(y);
                    BlockState state = area.level.getBlockState(pos);
                    if (state.isAir()) continue;
                    if (state.is(BlockTags.LOGS) || state.is(BlockTags.LEAVES) || state.getBlock() instanceof BushBlock) {
                        if (!obstructed) obstructions.add(row(pos, state));
                        obstructed = true;
                    } else {
                        blocks.add(row(pos, state));
                        break;
                    }
                }
                cursor++;
                budget -= 16;
            }
            return cursor < width*depth ? null : Map.of("blocks", blocks, "obstructions", obstructions);
        }

        Object advance() {
            area.checkBorder();
            int width = area.max.getX() - area.min.getX() + 1;
            int depth = area.max.getZ() - area.min.getZ() + 1;
            if (surfaceOnly) return surface(width, depth);
            int end = (int) Math.min(area.volume(), cursor + 32_768);
            BlockPos.MutableBlockPos pos = new BlockPos.MutableBlockPos();
            for (; cursor < end; cursor++) {
                int x = area.min.getX() + cursor % width;
                int z = area.min.getZ() + cursor / width % depth;
                int y = area.min.getY() + cursor / width / depth;
                pos.set(x, y, z);
                if (!area.level.hasChunkAt(pos)) throw new IllegalStateException("Chunk unloaded during scan");
                BlockState state = area.level.getBlockState(pos);
                if (!state.isAir()) blocks.add(row(pos, state));
            }
            if (cursor < area.volume()) return null;
            return Map.of("blocks", blocks);
        }
    }
}
