package cc.deuterium.archivox;

import java.util.HashMap;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.Heightmap;

/** Server-side limits for an explicitly authorized terrain diff, before any journal write. */
final class TerrainGuard {
    private static final int MAX_DELTA = 4;
    private final ServerLevel level;
    private final Region region;
    private final Map<BlockPos,Column> columns = new HashMap<>();
    private int cells;

    private static final class Column {
        final int top;
        int lowest = Integer.MAX_VALUE, highest = Integer.MIN_VALUE, count;
        boolean started;
        Column(int top) { this.top = top; }
    }

    TerrainGuard(Region region) {
        this.region = region;
        level = region.level();
    }

    private static boolean soil(BlockState state) {
        return state.is(Blocks.DIRT) || state.is(Blocks.STONE) || state == Blocks.GRASS_BLOCK.defaultBlockState();
    }

    private static void require(boolean condition, BlockPos pos, String reason) {
        if (!condition) throw new IllegalArgumentException(reason + " at " + pos.toShortString());
    }

    private int top(BlockPos p) {
        require(level.hasChunkAt(p), p, "Unloaded terrain");
        return level.getHeight(Heightmap.Types.WORLD_SURFACE,p.getX(),p.getZ()) - 1;
    }

    void accept(BlockPos p, BlockState before, BlockState after) {
        // Additive building cells (including stone walls) keep the existing air-only rules.
        // Include soil fill and every non-air replacement, even when the final cell is a wall.
        if (before.is(Blocks.AIR) && !after.is(Blocks.DIRT) && !after.is(Blocks.GRASS_BLOCK)) return;
        require(++cells <= 4096,p,"Terrain budget exceeded");
        require(p.getX()>region.min().getX() && p.getX()<region.max().getX()
                && p.getZ()>region.min().getZ() && p.getZ()<region.max().getZ(),p,"Terrain needs a one-column margin");
        Column c=columns.computeIfAbsent(p.atY(0),k->new Column(top(p)));
        int y=p.getY();
        if (before.is(Blocks.AIR)) {
            require(soil(after) && y>c.top && y<=c.top+MAX_DELTA,p,"Unsafe terrain fill");
        } else {
            require(soil(before),p,"Only exposed natural soil can be replaced");
            int depth=c.top-y;
            // Four cuts may also change the new surface cap, but never remove it.
            require(depth>=0 && (depth<MAX_DELTA || depth==MAX_DELTA && soil(after)),p,"Terrain cut too deep");
        }
        c.lowest=Math.min(c.lowest,y);
        c.highest=Math.max(c.highest,y);
        c.count++;
        checkSides(p);
    }

    private void checkSides(BlockPos p) {
        for (Direction direction : Direction.Plane.HORIZONTAL) {
            BlockPos side=p.relative(direction);
            int height=top(side);
            BlockState state=level.getBlockState(side);
            require(soil(state) || (state.is(Blocks.AIR) && height<p.getY()),side,"Unsafe adjacent fluid, cavity or block");
        }
    }

    private void checkBase(BlockPos key,Column c) {
        BlockPos foot=key.atY(c.lowest-2);
        require(region.contains(foot) && soil(level.getBlockState(foot))
                && soil(level.getBlockState(foot.above())),foot,"Missing two natural support layers");
    }

    void finish() {
        columns.forEach((key,c)->{
            require(c.highest-c.lowest+1==c.count && c.lowest<=c.top+1 && c.highest>=c.top,
                    key.atY(c.lowest),"Terrain changes must be continuous from the exposed surface");
            require(Math.max(c.top,c.highest)-Math.min(c.top,c.lowest)<=MAX_DELTA,
                    key.atY(c.highest),"Combined terrain depth exceeded");
            checkBase(key,c);
        });
    }

    void beforeWrite(BlockPos p) {
        Column c=columns.get(p.atY(0));
        if(c==null || c.started)return;
        require(top(p)==c.top,p,"Terrain changed since validation");
        checkBase(p,c);
        c.started=true;
    }
}
