package cc.deuterium.archivox;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.resources.ResourceLocation;

/** Immutable, per-operation snapshot of the administrator's inclusive no-write boxes. */
final class ProtectedBoxes {
    private static final Path CONFIG = Path.of("config", "archivox-protected.json");
    private record Box(BlockPos min, BlockPos max) {
        boolean contains(BlockPos p) {
            return p.getX() >= min.getX() && p.getX() <= max.getX()
                    && p.getY() >= min.getY() && p.getY() <= max.getY()
                    && p.getZ() >= min.getZ() && p.getZ() <= max.getZ();
        }

        boolean overlaps(Region r) {
            return min.getX() <= r.max().getX() && max.getX() >= r.min().getX()
                    && min.getY() <= r.max().getY() && max.getY() >= r.min().getY()
                    && min.getZ() <= r.max().getZ() && max.getZ() >= r.min().getZ();
        }
    }

    private final List<Box> boxes = new ArrayList<>();

    ProtectedBoxes(Region region) throws IOException {
        if (Files.notExists(CONFIG)) return;
        if (!Files.isRegularFile(CONFIG) || Files.size(CONFIG) > 1_048_576) {
            throw new IOException("Expected a readable " + CONFIG + " up to 1 MiB");
        }
        try {
            JsonArray input = JsonParser.parseString(Files.readString(CONFIG)).getAsJsonArray();
            if (input.size() > 256) throw new IllegalArgumentException("Too many protected boxes");
            for (var item : input) {
                JsonObject entry = item.getAsJsonObject();
                ResourceLocation dimension = ResourceLocation.parse(entry.get("dimension").getAsString());
                Box box = new Box(corner(entry, "min"), corner(entry, "max"));
                if (!box.contains(box.min())) throw new IllegalArgumentException("Inverted bounds");
                if (dimension.equals(region.level().dimension().location()) && box.overlaps(region)) boxes.add(box);
            }
        } catch (RuntimeException e) {
            throw new IllegalArgumentException("Invalid " + CONFIG + " — expected up to 256 {dimension,min,max} entries", e);
        }
    }

    private static BlockPos corner(JsonObject input, String field) {
        JsonArray coordinates = input.getAsJsonArray(field);
        if (coordinates.size() != 3) throw new IllegalArgumentException("Expected XYZ coordinates");
        return Region.position(coordinates);
    }

    List<Map<String,int[]>> describe() {
        return boxes.stream().map(box -> Map.of("min", xyz(box.min()), "max", xyz(box.max()))).toList();
    }

    private static int[] xyz(BlockPos p) {
        return new int[]{p.getX(), p.getY(), p.getZ()};
    }

    void check(BlockPos p) {
        for (Box box : boxes) {
            if (box.contains(p)) throw new IllegalArgumentException("Protected area at " + p.toShortString());
        }
    }
}
