package cc.deuterium.archivox;

import com.google.gson.JsonArray;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.FloatTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtUtils;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;

/** Packet-only block displays. No entity is added to a level or saved to disk. */
final class GhostPreview {
    private static final int LIMIT = 512;
    private record Cell(BlockPos pos, String expected, String state) {}
    private record Box(BlockPos min, int width, int height, int depth, Block glass) {}

    private final List<Cell> cells = new ArrayList<>();
    private final List<Box> boxes = new ArrayList<>();
    private final int[] ids;
    private int spawned;
    private boolean visible;

    GhostPreview(Region region, JsonArray rows, boolean terrain) {
        if (rows == null || rows.isEmpty() || rows.size() > Region.MAX_CHANGES) {
            throw new IllegalArgumentException("Expected 1.." + Region.MAX_CHANGES + " preview blocks");
        }
        Map<BlockPos,Block> todo = new HashMap<>();
        for (var item : rows) {
            JsonArray row = item.getAsJsonArray();
            if (row.size() != (terrain ? 5 : 4)) throw new IllegalArgumentException("Invalid preview row length");
            BlockPos pos = Region.position(row);
            String expected = terrain ? row.get(3).getAsString() : "minecraft:air";
            String state = row.get(terrain ? 4 : 3).getAsString();
            if (!region.contains(pos) || state.length() > 128 || expected.length() > 128 || todo.put(pos, tint(state)) != null) {
                throw new IllegalArgumentException("Invalid, duplicate or out-of-bounds preview block");
            }
            cells.add(new Cell(pos,expected,state));
        }
        // Lowest Y, then Z and X: merge equal tints into positive-axis rectangular prisms.
        for (var start : todo.keySet().stream().sorted().toList()) {
            Block glass = todo.get(start);
            if (glass == null) continue;
            int w = 1, d = 1, h = 1;
            while (todo.get(start.east(w)) == glass) w++;
            depth: while (true) {
                for (int x=0; x<w; x++) if (todo.get(start.offset(x,0,d)) != glass) break depth;
                d++;
            }
            height: while (true) {
                for (int z=0; z<d; z++) for (int x=0; x<w; x++) {
                    if (todo.get(start.offset(x,h,z)) != glass) break height;
                }
                h++;
            }
            for (var pos : BlockPos.betweenClosed(start,start.offset(w-1,h-1,d-1))) todo.remove(pos);
            boxes.add(new Box(start,w,h,d,glass));
        }
        ids = new int[Math.min(LIMIT,boxes.size())];
    }

    private static Block tint(String state) {
        if (state.equals("minecraft:air")) return Blocks.RED_STAINED_GLASS;
        if (state.contains("lantern") || state.contains("glowstone") || state.contains("gold")) return Blocks.YELLOW_STAINED_GLASS;
        if (state.contains("glass")) return Blocks.LIME_STAINED_GLASS;
        if (state.contains("wood") || state.contains("planks") || state.contains("log")
                || state.contains("red_") || state.contains("orange")) return Blocks.ORANGE_STAINED_GLASS;
        return Blocks.LIGHT_BLUE_STAINED_GLASS;
    }

    void verify(JsonArray changes) {
        if (changes == null || changes.size() != cells.size()) throw new IllegalArgumentException("Preview size changed");
        for (int i=0; i<cells.size(); i++) {
            JsonArray row = changes.get(i).getAsJsonArray();
            Cell cell = cells.get(i);
            if (row.size()!=5 || !cell.pos.equals(Region.position(row)) || !cell.expected.equals(row.get(3).getAsString())
                    || !cell.state.equals(row.get(4).getAsString())) {
                throw new IllegalArgumentException("Build differs from preview at index " + i);
            }
        }
    }

    String summary() {
        return boxes.size() > LIMIT ? "复杂方案，抽样显示 " + LIMIT + "/" + boxes.size() + " 个色块。"
                : "预览共 " + boxes.size() + " 个合并色块。";
    }

    // Construct metadata through the vanilla display's NBT decoder, without fixed protocol indices.
    // Instantiating a display reserves a unique vanilla entity ID even though it never enters the world.
    private static final class Marker extends Display.BlockDisplay {
        Marker(ServerLevel level, Box box) {
            super(EntityType.BLOCK_DISPLAY,level);
            CompoundTag tag = new CompoundTag();
            tag.put("block_state", NbtUtils.writeBlockState(box.glass.defaultBlockState()));
            tag.putFloat("view_range", 2.0f);
            // Removal markers must protrude just outside the still-solid terrain.
            float padding = box.glass == Blocks.RED_STAINED_GLASS ? 0.016f : -0.012f;
            ListTag matrix = new ListTag();
            for (int i=0; i<16; i++) matrix.add(FloatTag.valueOf(switch (i) {
                case 0 -> box.width + padding;
                case 5 -> box.height + padding;
                case 10 -> box.depth + padding;
                case 15 -> 1f;
                default -> 0f;
            }));
            tag.put("transformation", matrix);
            readAdditionalSaveData(tag);
        }
    }

    private int sendBox(ServerLevel level, ServerPlayer viewer, Box box) {
        Marker marker = new Marker(level,box);
        int id = marker.getId();
        BlockPos p = box.min;
        double inset = box.glass == Blocks.RED_STAINED_GLASS ? -0.008 : 0.006;
        var spawn = new ClientboundAddEntityPacket(id,marker.getUUID(),p.getX()+inset,p.getY()+inset,p.getZ()+inset,
                0,0,EntityType.BLOCK_DISPLAY,0,net.minecraft.world.phys.Vec3.ZERO,0);
        var data = marker.getEntityData().getNonDefaultValues();
        if (data == null || data.stream().noneMatch(v -> box.glass.defaultBlockState().equals(v.value()))) {
            throw new IllegalStateException("Missing stained glass display metadata");
        }
        var metadata = new ClientboundSetEntityDataPacket(id,data);
        if (viewer != null) {
            ids[spawned++] = id;
            viewer.connection.send(spawn);
            viewer.connection.send(metadata);
        }
        return id;
    }

    void start(ServerLevel level, ServerPlayer viewer) {
        sendBox(level,viewer,boxes.getFirst());
        visible = viewer != null;
    }

    void advance(ServerPlayer viewer) {
        if (!visible) return;
        int end = Math.min(ids.length,spawned+16);
        while (spawned < end) {
            int index = ids.length == 1 ? 0 : spawned * (boxes.size()-1) / (ids.length-1);
            sendBox(viewer.serverLevel(),viewer,boxes.get(index));
        }
    }

    boolean toggle(ServerPlayer viewer) {
        if (visible) hide(viewer);
        else start(viewer.serverLevel(),viewer);
        return visible;
    }

    void hide(ServerPlayer viewer) {
        visible = false;
        if (viewer != null && spawned != 0) {
            viewer.connection.send(new ClientboundRemoveEntitiesPacket(Arrays.copyOf(ids,spawned)));
        }
        spawned = 0;
    }
}
