package com.lanstard.worldsmith.sim;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.lanstard.worldsmith.core.structure.BlockSpec;
import com.lanstard.worldsmith.core.world.Grid;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;

import static com.lanstard.worldsmith.core.io.JsonInput.*;

public final class SimAssetCatalog {
    public static final String PLAINS = "minecraft:plains";
    private static final Set<String> ENTITY_TYPES = Set.of("""
            furnace chest trapped_chest ender_chest jukebox dispenser dropper brewing_stand enchanting_table
            end_portal beacon daylight_detector hopper comparator structure_block end_gateway command_block
            shulker_box conduit barrel smoker blast_furnace lectern bell jigsaw campfire beehive sculk_sensor
            calibrated_sculk_sensor sculk_catalyst sculk_shrieker chiseled_bookshelf decorated_pot
            """.strip().split("\\s+"));
    // 取自原版 1.20.1 的 BlockState.blocksMotion()，独立于渲染模型、遮挡和 tint。
    private static final Set<String> VANILLA_NON_SOLID = Set.of("""
            acacia_button acacia_sapling activator_rail air allium attached_melon_stem attached_pumpkin_stem azalea
            azure_bluet bamboo_button bamboo_sapling beetroots big_dripleaf big_dripleaf_stem birch_button
            birch_sapling black_candle black_carpet blue_candle blue_carpet blue_orchid brain_coral brain_coral_fan
            brain_coral_wall_fan brown_candle brown_carpet brown_mushroom bubble_column bubble_coral
            bubble_coral_fan bubble_coral_wall_fan candle carrots cave_air cave_vines cave_vines_plant cherry_button
            cherry_sapling chorus_flower chorus_plant cobweb cocoa comparator cornflower creeper_head
            creeper_wall_head crimson_button crimson_fungus crimson_roots cyan_candle cyan_carpet dandelion
            dark_oak_button dark_oak_sapling dead_bush detector_rail dragon_head dragon_wall_head end_gateway
            end_portal end_rod fern fire fire_coral fire_coral_fan fire_coral_wall_fan flower_pot flowering_azalea
            frogspawn glow_lichen grass gray_candle gray_carpet green_candle green_carpet hanging_roots horn_coral
            horn_coral_fan horn_coral_wall_fan jungle_button jungle_sapling kelp kelp_plant ladder large_fern lava
            lever light light_blue_candle light_blue_carpet light_gray_candle light_gray_carpet lilac
            lily_of_the_valley lily_pad lime_candle lime_carpet magenta_candle magenta_carpet mangrove_button
            mangrove_propagule melon_stem moss_carpet nether_portal nether_sprouts nether_wart oak_button
            oak_sapling orange_candle orange_carpet orange_tulip oxeye_daisy peony piglin_head piglin_wall_head
            pink_candle pink_carpet pink_petals pink_tulip pitcher_crop pitcher_plant player_head player_wall_head
            polished_blackstone_button poppy potatoes potted_acacia_sapling potted_allium potted_azalea_bush
            potted_azure_bluet potted_bamboo potted_birch_sapling potted_blue_orchid potted_brown_mushroom
            potted_cactus potted_cherry_sapling potted_cornflower potted_crimson_fungus potted_crimson_roots
            potted_dandelion potted_dark_oak_sapling potted_dead_bush potted_fern potted_flowering_azalea_bush
            potted_jungle_sapling potted_lily_of_the_valley potted_mangrove_propagule potted_oak_sapling
            potted_orange_tulip potted_oxeye_daisy potted_pink_tulip potted_poppy potted_red_mushroom
            potted_red_tulip potted_spruce_sapling potted_torchflower potted_warped_fungus potted_warped_roots
            potted_white_tulip potted_wither_rose powder_snow powered_rail pumpkin_stem purple_candle purple_carpet
            rail red_candle red_carpet red_mushroom red_tulip redstone_torch redstone_wall_torch redstone_wire
            repeater rose_bush scaffolding sea_pickle seagrass skeleton_skull skeleton_wall_skull small_dripleaf
            snow soul_fire soul_torch soul_wall_torch spore_blossom spruce_button spruce_sapling stone_button
            structure_void sugar_cane sunflower sweet_berry_bush tall_grass tall_seagrass torch torchflower
            torchflower_crop tripwire tripwire_hook tube_coral tube_coral_fan tube_coral_wall_fan twisting_vines
            twisting_vines_plant vine void_air wall_torch warped_button warped_fungus warped_roots water
            weeping_vines weeping_vines_plant wheat white_candle white_carpet white_tulip wither_rose
            wither_skeleton_skull wither_skeleton_wall_skull yellow_candle yellow_carpet zombie_head zombie_wall_head
            """.strip().split("\\s+"));
    private static final String[] FACE_NAMES = {"up", "down", "north", "south", "east", "west"};
    private static final int[] EMPTY_TILES = new int[6];
    static final Box CUBE = new Box(0, 0, 0, 1, 1, 1, null);
    static final List<Box> FULL = List.of(CUBE);

    enum Layer { OPAQUE, CUTOUT, TRANSLUCENT }
    enum Tint { NONE, GRASS, FOLIAGE, WATER }

    record CustomQuad(Grid.Vec[] vertices, Grid.Vec normal, boolean doubleSided) {}

    record BoxFace(float[] uv, int cullFace, Tint tint, int fixedTint, CustomQuad quad) {
        static final BoxFace HIDDEN = new BoxFace(null, -1, null, -1, null);
    }

    record Box(float x0, float y0, float z0, float x1, float y1, float z1, int[] tiles, BoxFace[] faces,
               boolean hasCustom) {
        Box(float x0, float y0, float z0, float x1, float y1, float z1, int[] tiles) {
            this(x0, y0, z0, x1, y1, z1, tiles, null, false);
        }

        boolean full() {
            return x0 == 0 && y0 == 0 && z0 == 0 && x1 == 1 && y1 == 1 && z1 == 1;
        }

        int tile(int face, int fallback) {
            return tiles == null || tiles[face] < 0 ? fallback : tiles[face];
        }

        BoxFace face(int face) { return faces == null ? null : faces[face]; }
    }

    private record Part(Predicate<Map<String, String>> matches, List<Box> boxes) {}

    record Multipart(List<Part> parts) {
        List<Box> boxes(Map<String, String> properties) {
            List<Box> result = new ArrayList<>();
            for (Part part : parts) {
                if (part.matches.test(properties)) result.addAll(part.boxes);
            }
            return List.copyOf(result);
        }
    }

    record Biome(int grass, int foliage, int water) {
        int color(Tint tint) {
            return switch (tint) {
                case GRASS -> grass;
                case FOLIAGE -> foliage;
                case WATER -> water;
                case NONE -> 0xffffff;
            };
        }
    }

    record State(String spec, String id, Map<String, String> properties, String shape, List<Box> boxes,
                 Layer layer, boolean air, boolean fluid, boolean occludes, boolean full, boolean flora,
                 boolean entity, boolean gravity, int emission, int rgb, double roughness, double[] lab,
                 int[] tiles, float[][] faceUvs, int overlay, Tint tint, Tint overlayTint,
                 Map<String, String> modelProperties, Multipart multipart) {
        int tile(int face) { return tiles[face < 6 ? face : 0]; }
        float[] faceUv(int face) { return faceUvs != null && face >= 0 && face < 6 ? faceUvs[face] : null; }

        Tint tint(int face) {
            return id.equals("minecraft:grass_block") && face != 0 && overlay >= 0 ? Tint.NONE
                    : id.equals("minecraft:grass_block") && face == 1 ? Tint.NONE : tint;
        }

        boolean foliage() { return tint == Tint.GRASS || tint == Tint.FOLIAGE || flora; }
    }

    private final Map<String, JsonObject> blocks = new TreeMap<>();
    private final Map<String, Biome> biomes = new TreeMap<>();
    private final Map<String, Integer> atlas = new LinkedHashMap<>();
    private final Map<String, Multipart> multipart = new LinkedHashMap<>();
    private final Set<Grid.Pos> overhangs = ConcurrentHashMap.newKeySet();
    private final ConcurrentHashMap<String, State> states = new ConcurrentHashMap<>();
    private final boolean fromAssets;

    public SimAssetCatalog(Path directory) throws IOException {
        fallback();
        JsonElement catalog = load(directory, "block_catalog.json");
        JsonElement biomeLut = load(directory, "biome_lut.json");
        JsonElement atlasMeta = load(directory, "atlas_meta.json");
        if (atlasMeta != null) {
            JsonObject meta = object(atlasMeta, "atlas_meta");
            JsonElement entries = value(meta, "tiles", "textures", "entries", "tile_indices", "tile_map");
            loadAtlas(entries == null ? meta : entries);
        }
        if (catalog != null) {
            loadBlocks(unwrap(catalog, "blocks", "entries", "catalog"));
            blocks.forEach((id, entry) -> {
                Multipart model = parseMultipart(value(entry, "multipart"));
                if (model != null) multipart.put(id, model);
            });
        }
        if (biomeLut != null) {
            loadBiomes(unwrap(biomeLut, "biomes", "entries", "colors"));
        }
        fromAssets = catalog != null;
    }

    static String resourceId(String name) { return BlockSpec.resourceId(name); }

    static String canonical(String raw) { return BlockSpec.parse(raw).toString(); }

    static String format(String id, Map<String, String> props) { return BlockSpec.format(id, props); }

    private static Map<String, String> properties(String raw) { return BlockSpec.parseProperties(raw); }

    boolean knowsBlock(String id) { return !fromAssets || blocks.containsKey(id); }

    boolean fullCatalog() { return fromAssets; }

    static boolean blocksMotion(State state) {
        if (state.air() || state.fluid()) { return false; }
        if (state.id().startsWith("minecraft:")) {
            String name = state.id().substring(10);
            return !VANILLA_NON_SOLID.contains(name) && !name.endsWith("_pressure_plate");
        }
        return !state.flora() && !state.boxes().isEmpty();
    }

    static String defaultEntityId(State state) {
        String id = state.id();
        if (id.startsWith("minecraft:")) {
            String name = id.substring(10);
            if (name.endsWith("_hanging_sign")) { return "minecraft:hanging_sign"; }
            if (name.endsWith("_sign")) { return "minecraft:sign"; }
            if (name.endsWith("_banner")) { return "minecraft:banner"; }
            if (name.endsWith("_bed")) { return "minecraft:bed"; }
            if (name.endsWith("_skull") || name.endsWith("_head") && !name.equals("piston_head")) { return "minecraft:skull"; }
            if (name.endsWith("_shulker_box")) { return "minecraft:shulker_box"; }
            if (ENTITY_TYPES.contains(name)) { return id; }
            return switch (name) {
                case "spawner" -> "minecraft:mob_spawner";
                case "moving_piston" -> "minecraft:piston";
                case "chain_command_block", "repeating_command_block" -> "minecraft:command_block";
                case "soul_campfire" -> "minecraft:campfire";
                case "bee_nest" -> "minecraft:beehive";
                case "suspicious_sand", "suspicious_gravel" -> "minecraft:brushable_block";
                default -> null;
            };
        }
        return null;
    }

    State state(String raw) {
        return states.computeIfAbsent(canonical(raw), this::resolve);
    }

    Biome biome(String name) { return biomes.getOrDefault(name, biomes.get(PLAINS)); }
    List<String> biomeIds() { return List.copyOf(biomes.keySet()); }
    boolean hasBiome(String id) { return biomes.containsKey(id); }
    Set<Grid.Pos> overhangs() { return Set.copyOf(overhangs); }

    private static Map<String, String> parseDefaultStateProperties(String defaultState) {
        if (defaultState == null || defaultState.isBlank()) {
            return Map.of();
        }
        String raw = defaultState.trim();
        int defStart = raw.indexOf('[');
        if (defStart >= 0 && raw.endsWith("]")) {
            return properties(raw.substring(defStart + 1, raw.length() - 1));
        }
        if (raw.contains("=")) {
            return properties(raw);
        }
        return Map.of();
    }

    Map<String, java.util.Set<String>> validProperties(String blockId) {
        JsonObject base = blocks.get(blockId);
        if (base == null) { return Map.of(); }
        Map<String, java.util.Set<String>> map = new LinkedHashMap<>();
        java.util.function.BiConsumer<String, String> addVal = (k, v) -> {
            var set = map.computeIfAbsent(k, ignored -> new java.util.LinkedHashSet<>());
            set.add(v);
            if ("true".equals(v)) { set.add("false"); }
            else if ("false".equals(v)) { set.add("true"); }
        };
        parseDefaultStateProperties(string(base, "default_state", "")).forEach(addVal);
        JsonElement vars = value(base, "variants", "states");
        if (vars != null && vars.isJsonObject()) {
            for (String k : vars.getAsJsonObject().keySet()) {
                if (k.contains("=")) {
                    String inner = k.contains("[") && k.endsWith("]") ? k.substring(k.indexOf('[') + 1, k.length() - 1) : k;
                    try { properties(inner).forEach(addVal); } catch (IllegalArgumentException ignored) {}
                }
            }
        }
        JsonElement mp = value(base, "multipart");
        if (mp != null && mp.isJsonArray()) {
            for (JsonElement part : mp.getAsJsonArray()) {
                if (!part.isJsonObject()) { continue; }
                collectWhenValues(part.getAsJsonObject().get("when"), addVal);
            }
        }
        return map;
    }

    private static void collectWhenValues(JsonElement when, java.util.function.BiConsumer<String, String> addVal) {
        if (when == null || !when.isJsonObject()) { return; }
        for (var e : when.getAsJsonObject().entrySet()) {
            String k = e.getKey();
            JsonElement v = e.getValue();
            if (("OR".equals(k) || "AND".equals(k)) && v.isJsonArray()) {
                for (JsonElement child : v.getAsJsonArray()) { collectWhenValues(child, addVal); }
            } else if (v.isJsonPrimitive()) {
                String raw = v.getAsString().toLowerCase(Locale.ROOT);
                if (raw.startsWith("!")) { raw = raw.substring(1); }
                for (String token : raw.split("\\|")) {
                    if (!token.isEmpty()) { addVal.accept(k, token); }
                }
            }
        }
    }

    private State resolve(String spec) {
        int start = spec.indexOf('[');
        String id = start < 0 ? spec : spec.substring(0, start);
        var props = start < 0 ? Map.<String, String>of() : Map.copyOf(properties(spec.substring(start + 1, spec.length() - 1)));
        JsonObject base = blocks.getOrDefault(id, new JsonObject());
        Map<String, String> defaultProps = parseDefaultStateProperties(string(base, "default_state", ""));
        Map<String, String> effectiveProps = props;
        if (!defaultProps.isEmpty()) {
            Map<String, String> merged = new TreeMap<>(defaultProps);
            merged.putAll(props);
            effectiveProps = Map.copyOf(merged);
        }
        JsonObject entry = variant(base, effectiveProps, spec);
        String inferred = inferShape(id);
        String shape = SimModels.isConnected(inferred) ? inferred : string(entry, "shape", inferred);
        boolean connected = SimModels.isConnected(shape);
        if (connected) {
            Map<String, String> merged = new LinkedHashMap<>(effectiveProps);
            boolean wall = shape.equals("wall");
            for (String side : SimModels.HORIZONTAL) merged.putIfAbsent(side, wall ? "none" : "false");
            if (wall) merged.putIfAbsent("up", "true");
            merged.putIfAbsent("waterlogged", "false");
            effectiveProps = Map.copyOf(merged);
        }
        boolean air = flag(entry, id.equals("minecraft:air") || id.equals("minecraft:cave_air") || id.equals("minecraft:void_air"), "air", "is_air");
        boolean fluid = flag(entry, id.equals("minecraft:water") || id.equals("minecraft:lava"), "fluid", "is_fluid");
        boolean flora = flag(entry, shape.equals("cross") || id.endsWith("_leaves") || id.endsWith("_vine"), "flora", "is_foliage");
        boolean glass = id.contains("glass") || id.endsWith(":ice") || id.endsWith("slime_block");
        String render = string(entry, "render_layer", string(entry, "layer", fluid || glass ? "translucent" : flora ? "cutout" : "opaque"));
        if (flag(entry, false, "translucent", "is_translucent")) {
            render = "translucent";
        } else if (flag(entry, false, "cutout", "is_cutout")) {
            render = "cutout";
        }
        Layer layer = switch (render.toLowerCase(Locale.ROOT)) {
            case "translucent", "transparent", "blend" -> Layer.TRANSLUCENT;
            case "cutout", "cutout_mipped", "foliage" -> Layer.CUTOUT;
            default -> Layer.OPAQUE;
        };
        int[] tiles = faceTiles(entry, (id.contains(":") ? id.replace(":", ":block/") : id), effectiveProps, entry != base);
        float[][] faceUvs = parseFaceUvs(value(entry, "faces"));
        Multipart parts = entry == base || connected ? multipart.get(id) : null;
        List<Box> boxes = parts == null ? boxes(value(entry, "boxes", "elements")) : parts.boxes(effectiveProps);
        if (parts == null && boxes.isEmpty()) {
            boxes = air ? List.of() : SimModels.boxes(id, shape, effectiveProps);
        }
        boolean fullBox = boxes.size() == 1 && boxes.get(0).full() && !boxes.get(0).hasCustom();
        boolean full = !connected && !fluid && fullBox && flag(entry, fullBox, "is_full_cube", "full_cube");
        boolean occludes = !connected && flag(entry, full && layer == Layer.OPAQUE && !air && !fluid, "occludes", "is_occluding");
        boolean entity = flag(entry, id.endsWith("chest") || id.endsWith("sign") || id.endsWith("furnace"), "has_block_entity", "block_entity");
        boolean gravity = flag(entry, id.endsWith(":sand") || id.endsWith("red_sand") || id.endsWith(":gravel")
                || id.endsWith("concrete_powder"), "is_gravity", "gravity");
        int emission = integer(entry, "light_emission", 0, 0, 15);
        if ("lit".equals(string(entry, "emission_property", "")) || (effectiveProps.containsKey("lit") && !entry.has("variants"))) {
            emission = "false".equals(effectiveProps.get("lit")) ? 0 : emission;
        }
        int rgb = color(value(entry, "rgb", "color", "map_color"), defaultColor(id));
        double roughness = number(entry, "roughness", 0.25, 0, 1);
        double[] lab = triple(value(entry, "lab", "cielab"), rgbLab(rgb));
        JsonElement tintRaw = value(entry, "tint", "tint_type", "tint_index");
        if (tintRaw == null && value(entry, "faces") != null && value(entry, "faces").isJsonArray()) {
            JsonArray facesArr = value(entry, "faces").getAsJsonArray();
            if (!facesArr.isEmpty() && facesArr.get(0).isJsonObject()) {
                tintRaw = value(facesArr.get(0).getAsJsonObject(), "tint", "tint_type");
            }
        }
        boolean untintedLeaves = id.equals("minecraft:cherry_leaves") || id.endsWith("azalea_leaves");
        Tint tint = tint(tintRaw, id.equals("minecraft:water") ? Tint.WATER
                : id.equals("minecraft:grass_block") || shape.equals("cross") && id.contains("grass") ? Tint.GRASS
                : (!untintedLeaves && id.endsWith("_leaves")) || id.contains("vine") ? Tint.FOLIAGE : Tint.NONE);
        int overlay = tile(value(entry, "overlay_tile", "overlay"), -1);
        if (overlay < 0 && id.equals("minecraft:grass_block") && !entry.has("overlay_tile")) {
            overlay = atlas.getOrDefault("minecraft:block/grass_block_side_overlay", -1);
        }
        Tint overlayTint = tint(value(entry, "overlay_tint"), Tint.GRASS);
        return new State(spec, id, props, shape, boxes, layer, air, fluid, occludes, full, flora, entity, gravity,
                emission, rgb, roughness, lab, tiles, faceUvs, overlay, tint, overlayTint, effectiveProps, parts);
    }

    private static float[][] parseFaceUvs(JsonElement facesRaw) {
        if (facesRaw == null || !facesRaw.isJsonArray()) { return null; }
        JsonArray arr = facesRaw.getAsJsonArray();
        float[][] out = null;
        int n = Math.min(6, arr.size());
        for (int i = 0; i < n; i++) {
            JsonElement el = arr.get(i);
            if (!el.isJsonObject()) { continue; }
            float[] uv = faceUv(el.getAsJsonObject());
            if (uv != null) {
                if (out == null) { out = new float[6][]; }
                out[i] = uv;
            }
        }
        return out;
    }

    private static float[] faceUv(JsonObject face) {
        JsonElement raw = value(face, "uv_corners");
        if (raw != null) {
            JsonArray corners = array(raw, "uv_corners", 4);
            float[] uv = new float[8];
            for (int i = 0; i < 4; i++) {
                JsonArray point = array(corners.get(i), "UV corner", 2);
                uv[2 * i] = (float) number(point.get(0), "U");
                uv[2 * i + 1] = (float) number(point.get(1), "V");
            }
            return uv;
        }
        int shift = Math.floorMod(integer(face, "rotation", 0), 360) / 90;
        if (shift == 0) return null;
        float[] corners = {0, 0, 0, 1, 1, 1, 1, 0};
        float[] uv = new float[8];
        for (int i = 0; i < 4; i++) {
            int source = 2 * ((i + shift) & 3);
            uv[2 * i] = corners[source];
            uv[2 * i + 1] = corners[source + 1];
        }
        return uv;
    }

    private JsonObject variant(JsonObject base, Map<String, String> props, String spec) {
        JsonElement raw = value(base, "variants", "states");
        if (raw == null) {
            return base;
        }
        JsonObject selected = null;
        int specificity = -1;
        if (raw.isJsonObject()) {
            for (var row : raw.getAsJsonObject().entrySet()) {
                String key = row.getKey();
                if (key.equals(spec)) {
                    selected = model(row.getValue());
                    break;
                }
                if (key.contains("[") && key.endsWith("]")) {
                    key = key.substring(key.indexOf('[') + 1, key.length() - 1);
                }
                if (!key.contains("=") && !key.isBlank() && !key.equals("default")) {
                    continue;
                }
                Map<String, String> expected = key.equals("default") ? Map.of() : properties(key);
                if (expected.size() > specificity && props.entrySet().containsAll(expected.entrySet())) {
                    selected = model(row.getValue());
                    specificity = expected.size();
                }
            }
        } else {
            for (JsonElement row : array(raw, "variants")) {
                JsonObject candidate = object(row, "variant");
                JsonElement when = value(candidate, "when", "properties", "state");
                Map<String, String> expected = new LinkedHashMap<>();
                if (when != null && when.isJsonObject()) {
                    when.getAsJsonObject().entrySet().forEach(property -> expected.put(property.getKey(), property.getValue().getAsString()));
                } else if (when != null) {
                    expected.putAll(properties(when.getAsString()));
                }
                if (expected.size() > specificity && props.entrySet().containsAll(expected.entrySet())) {
                    selected = candidate;
                    specificity = expected.size();
                }
            }
        }
        if (selected == null) {
            return base;
        }
        JsonObject merged = base.deepCopy();
        for (var field : selected.entrySet()) {
            var old = merged.get(field.getKey());
            if (old != null && old.isJsonObject() && field.getValue().isJsonObject()) {
                field.getValue().getAsJsonObject().entrySet().forEach(item -> old.getAsJsonObject().add(item.getKey(), item.getValue()));
            } else {
                merged.add(field.getKey(), field.getValue());
            }
        }
        return merged;
    }

    private static JsonObject model(JsonElement row) {
        if (row.isJsonObject()) {
            return row.getAsJsonObject();
        }
        JsonObject result = new JsonObject();
        result.add("boxes", row);
        return result;
    }

    private int[] faceTiles(JsonObject entry, String texture, Map<String, String> properties, boolean variantMatched) {
        JsonElement raw = value(entry, "tiles", "faces", "textures", "face_tiles");
        int fallback = tile(value(entry, "tile_index", "tile", "texture"), atlas.getOrDefault(texture, 0));
        if (raw == null && fallback == 0 && entry.isEmpty()) {
            return EMPTY_TILES;
        }
        int[] out = faceTiles(raw, fallback);
        if (entry.has("top_tile")) { out[0] = tile(entry.get("top_tile"), out[0]); }
        if (entry.has("bottom_tile")) { out[1] = tile(entry.get("bottom_tile"), out[1]); }
        if (entry.has("side_tile")) {
            for (int i = 2; i < 6; i++) { out[i] = tile(entry.get("side_tile"), out[i]); }
        }
        String axis = properties.getOrDefault("axis", "y");
        if (!variantMatched && (axis.equals("x") || axis.equals("z"))) {
            int end1 = axis.equals("x") ? 4 : 3, end2 = axis.equals("x") ? 5 : 2;
            int side = out[end1];
            out[end1] = out[0];
            out[end2] = out[1];
            out[0] = side;
            out[1] = side;
        }
        return out;
    }

    private int[] faceTiles(JsonElement raw, int fallback) {
        int[] out = new int[6];
        for (int i = 0; i < out.length; i++) {
            if (raw == null) {
                out[i] = fallback;
            } else if (raw.isJsonObject()) {
                JsonObject faces = raw.getAsJsonObject();
                JsonElement face = value(faces, FACE_NAMES[i], i == 0 ? "top" : i == 1 ? "bottom" : "side", "all", "default");
                out[i] = tile(face, fallback);
            } else if (raw.isJsonArray()) {
                out[i] = i < raw.getAsJsonArray().size() ? tile(raw.getAsJsonArray().get(i), fallback) : fallback;
            } else {
                out[i] = tile(raw, fallback);
            }
        }
        return out;
    }

    private int tile(JsonElement value, int fallback) {
        if (value == null || value.isJsonNull()) {
            return fallback;
        }
        if (value.isJsonObject()) {
            return tile(value(value.getAsJsonObject(), "tile_index", "tile", "index", "texture", "id"), fallback);
        }
        if (!value.isJsonPrimitive()) {
            return fallback;
        }
        if (value.getAsJsonPrimitive().isNumber()) {
            int index = integer(value, "tile index");
            if (index < 0 || index > 65535) {
                throw new IllegalArgumentException("Tile index outside uint16");
            }
            return index;
        }
        String texture = value.getAsString();
        return atlas.getOrDefault(texture, atlas.getOrDefault(texture.replaceFirst("^minecraft:block/", ""), fallback));
    }

    private Multipart parseMultipart(JsonElement input) {
        if (input == null) return null;
        List<Part> parts = new ArrayList<>();
        for (var raw : array(input, "multipart")) {
            JsonObject part = object(raw, "multipart entry");
            JsonElement apply = value(part, "apply");
            if (apply == null) continue;
            if (apply.isJsonArray()) {
                JsonArray options = apply.getAsJsonArray();
                if (options.isEmpty()) continue;
                apply = options.get(0);
            }
            JsonObject geometry = object(apply, "multipart apply");
            JsonElement elements = value(geometry, "boxes", "elements");
            JsonElement faces = value(geometry, "faces");
            if (elements == null && faces == null) continue;
            List<Box> boxes = boxes(elements);
            if (boxes.isEmpty() && flag(geometry, elements == null && faces != null, "is_full_cube", "full_cube")) {
                boxes = List.of(bakedBox(0, 0, 0, 1, 1, 1, faceTiles(faces, -1), faces, false));
            }
            JsonElement when = value(part, "when");
            parts.add(new Part(when == null ? properties -> true : condition(object(when, "multipart when")), boxes));
        }
        return parts.isEmpty() ? null : new Multipart(List.copyOf(parts));
    }

    private static Predicate<Map<String, String>> condition(JsonObject when) {
        List<Predicate<Map<String, String>>> predicates = new ArrayList<>();
        for (var entry : when.entrySet()) {
            String key = entry.getKey();
            if (key.equals("OR") || key.equals("AND")) {
                List<Predicate<Map<String, String>>> children = new ArrayList<>();
                for (JsonElement child : array(entry.getValue(), key)) {
                    children.add(condition(object(child, key + " condition")));
                }
                predicates.add(key.equals("OR") ? props -> children.stream().anyMatch(child -> child.test(props))
                        : props -> children.stream().allMatch(child -> child.test(props)));
            } else {
                String values = entry.getValue().getAsString().toLowerCase(Locale.ROOT);
                boolean negate = values.startsWith("!");
                List<String> allowed = List.of((negate ? values.substring(1) : values).split("\\|"));
                predicates.add(props -> props.containsKey(key) && (allowed.contains(props.get(key)) != negate));
            }
        }
        return props -> predicates.stream().allMatch(predicate -> predicate.test(props));
    }

    private List<Box> boxes(JsonElement raw) {
        if (raw == null) {
            return List.of();
        }
        List<Box> result = new ArrayList<>();
        for (JsonElement element : array(raw, "boxes")) {
            JsonArray dims;
            int[] tiles = null;
            JsonElement rawFaces = null;
            if (element.isJsonObject()) {
                JsonObject box = element.getAsJsonObject();
                var min = array(value(box, "min", "from"), "box min", 3);
                var max = array(value(box, "max", "to"), "box max", 3);
                dims = new JsonArray(6);
                dims.addAll(min);
                dims.addAll(max);
                JsonElement rawTiles = value(box, "tiles", "faces", "textures");
                if (rawTiles != null) { tiles = faceTiles(rawTiles, -1); }
                rawFaces = value(box, "faces");
            } else {
                dims = array(element, "box", 6);
            }
            float[] v = new float[6];
            boolean modelUnits = false;
            for (int i = 0; i < v.length; i++) {
                v[i] = (float) number(dims.get(i), "box coordinate");
                modelUnits |= Math.abs(v[i]) > 1;
            }
            if (modelUnits) {
                for (int i = 0; i < v.length; i++) { v[i] /= 16; }
            }
            for (int axis = 0; axis < 3; axis++) {
                if (v[axis] > v[axis + 3]) {
                    float tmp = v[axis];
                    v[axis] = v[axis + 3];
                    v[axis + 3] = tmp;
                }
                if (v[axis + 3] - v[axis] < 0.001f) {
                    if (v[axis + 3] + 0.002f <= 1.0f) {
                        v[axis + 3] = v[axis] + 0.002f;
                    } else {
                        v[axis] = Math.max(0.0f, v[axis + 3] - 0.002f);
                    }
                }
            }
            result.add(bakedBox(v[0], v[1], v[2], v[3], v[4], v[5], tiles, rawFaces, modelUnits));
        }
        return List.copyOf(result);
    }

    private Box bakedBox(float x0, float y0, float z0, float x1, float y1, float z1,
                         int[] tiles, JsonElement rawFaces, boolean modelUnits) {
        if (rawFaces == null || !rawFaces.isJsonArray() && !rawFaces.isJsonObject()) {
            return new Box(x0, y0, z0, x1, y1, z1, tiles);
        }
        BoxFace[] faces = new BoxFace[6];
        boolean hasCustom = false;
        for (int side = 0; side < faces.length; side++) {
            JsonElement raw = rawFaces.isJsonObject() ? rawFaces.getAsJsonObject().get(FACE_NAMES[side])
                    : side < rawFaces.getAsJsonArray().size() ? rawFaces.getAsJsonArray().get(side) : null;
            if (raw == null) continue;
            if (raw.isJsonNull()) {
                faces[side] = BoxFace.HIDDEN;
                continue;
            }
            if (!raw.isJsonObject()) continue;
            JsonObject face = raw.getAsJsonObject();
            CustomQuad quad = customQuad(face, modelUnits);
            hasCustom |= quad != null;
            int cullFace = java.util.Arrays.asList(FACE_NAMES).indexOf(string(face, "cullface", ""));
            float[] uv = quad != null && !face.has("uv_corners") ? null : faceUv(face);
            faces[side] = new BoxFace(uv, cullFace, tint(value(face, "tint", "tint_type"), null),
                    color(value(face, "fixed_tint"), -1), quad);
        }
        return new Box(x0, y0, z0, x1, y1, z1, tiles, faces, hasCustom);
    }

    private CustomQuad customQuad(JsonObject face, boolean modelUnits) {
        JsonElement raw = value(face, "vertices");
        if (raw == null) return null;
        JsonArray entries = array(raw, "face vertices", 4);
        Grid.Vec[] vertices = new Grid.Vec[4];
        for (int i = 0; i < vertices.length; i++) {
            Grid.Vec vertex = Grid.vector(entries.get(i), "face vertex");
            vertices[i] = modelUnits ? vertex.scale(1.0 / 16) : vertex;
        }
        Grid.Vec normal = vertices[1].subtract(vertices[0]).cross(vertices[3].subtract(vertices[0])).normalize();
        registerOverhang(vertices);
        return new CustomQuad(vertices, normal, bool(face, "double_sided", false));
    }

    private void registerOverhang(Grid.Vec[] vertices) {
        int minX = 0, minY = 0, minZ = 0, maxX = 0, maxY = 0, maxZ = 0;
        for (Grid.Vec vertex : vertices) {
            if (vertex.x < 0) minX = -1;
            if (vertex.y < 0) minY = -1;
            if (vertex.z < 0) minZ = -1;
            if (vertex.x > 1) maxX = 1;
            if (vertex.y > 1) maxY = 1;
            if (vertex.z > 1) maxZ = 1;
        }
        for (int y = minY; y <= maxY; y++) {
            for (int z = minZ; z <= maxZ; z++) {
                for (int x = minX; x <= maxX; x++) {
                    if (x != 0 || y != 0 || z != 0) overhangs.add(new Grid.Pos(x, y, z));
                }
            }
        }
    }

    private static JsonElement load(Path directory, String name) throws IOException {
        Path file = directory == null ? null : directory.resolve(name);
        if (file == null || Files.notExists(file)) {
            return null;
        }
        if (!Files.isRegularFile(file) || Files.size(file) > 64L * 1024 * 1024) {
            throw new IOException("Invalid asset file: " + file);
        }
        try (var reader = Files.newBufferedReader(file)) {
            return JsonParser.parseReader(reader);
        }
    }

    private static JsonElement unwrap(JsonElement data, String... keys) {
        JsonElement items = data.isJsonObject() ? value(data.getAsJsonObject(), keys) : null;
        return items == null ? data : items;
    }

    private void loadAtlas(JsonElement data) {
        if (data.isJsonObject()) {
            data.getAsJsonObject().entrySet().forEach(entry -> {
                JsonElement raw = entry.getValue();
                if (raw.isJsonObject() || raw.isJsonPrimitive() && raw.getAsJsonPrimitive().isNumber()) {
                    int index = tile(raw, -1);
                    if (index >= 0) { atlas.put(entry.getKey(), index); }
                }
            });
        } else {
            var entries = array(data, "atlas tiles");
            for (int i = 0; i < entries.size(); i++) {
                JsonElement entry = entries.get(i);
                if (entry.isJsonObject()) {
                    JsonObject row = entry.getAsJsonObject();
                    String name = text(value(row, "name", "id", "texture", "path"));
                    if (name != null) { atlas.put(name, tile(row, i)); }
                } else if (entry.isJsonPrimitive() && entry.getAsJsonPrimitive().isString()) {
                    atlas.put(entry.getAsString(), i);
                }
            }
        }
    }

    private void loadBlocks(JsonElement data) {
        if (data.isJsonObject()) {
            data.getAsJsonObject().entrySet().forEach(row -> {
                if (row.getValue().isJsonObject()) { putBlock(row.getKey(), row.getValue().getAsJsonObject()); }
            });
        } else {
            for (JsonElement entry : array(data, "block catalog")) {
                JsonObject row = object(entry, "block");
                putBlock(string(value(row, "id", "name", "block"), "block id"), row);
            }
        }
    }

    private void putBlock(String raw, JsonObject row) {
        String state = canonical(raw);
        int suffix = state.indexOf('[');
        String id = suffix < 0 ? state : state.substring(0, suffix);
        JsonObject block = blocks.computeIfAbsent(id, ignored -> new JsonObject());
        if (suffix < 0) {
            row.entrySet().forEach(field -> block.add(field.getKey(), field.getValue()));
        } else {
            if (!block.has("variants")) { block.add("variants", new JsonObject()); }
            block.getAsJsonObject("variants").add(state, row);
        }
    }

    private void loadBiomes(JsonElement data) {
        if (data.isJsonObject()) {
            for (var entry : data.getAsJsonObject().entrySet()) {
                if (entry.getValue().isJsonObject()) { putBiome(entry.getKey(), entry.getValue().getAsJsonObject()); }
            }
        } else {
            for (JsonElement element : array(data, "biome LUT")) {
                JsonObject entry = object(element, "biome");
                putBiome(string(value(entry, "id", "name", "biome"), "biome id"), entry);
            }
        }
    }

    private void putBiome(String id, JsonObject entry) {
        String key = resourceId(id);
        Biome fallback = biome(key);
        biomes.put(key, new Biome(color(value(entry, "grass", "grass_color"), fallback.grass),
                color(value(entry, "foliage", "foliage_color"), fallback.foliage),
                color(value(entry, "water", "water_color"), fallback.water)));
    }

    private static String text(JsonElement e) {
        return e == null || !e.isJsonPrimitive() ? null : e.getAsString();
    }

    private static boolean flag(JsonObject e, boolean fallback, String... keys) {
        JsonElement flag = value(e, keys);
        return flag == null ? fallback : flag.getAsBoolean();
    }

    private static Tint tint(JsonElement e, Tint fallback) {
        String name = text(e);
        if (name == null) { return fallback; }
        return switch (name.toLowerCase(Locale.ROOT)) {
            case "grass" -> Tint.GRASS;
            case "foliage", "leaves" -> Tint.FOLIAGE;
            case "water" -> Tint.WATER;
            case "none", "false", "-1" -> Tint.NONE;
            default -> fallback;
        };
    }

    private static int color(JsonElement raw, int fallback) {
        if (raw == null) { return fallback; }
        if (raw.isJsonArray()) {
            JsonArray values = raw.getAsJsonArray();
            return Math.round(values.get(0).getAsFloat()) << 16 | Math.round(values.get(1).getAsFloat()) << 8
                    | Math.round(values.get(2).getAsFloat());
        }
        if (raw.isJsonObject()) {
            JsonObject rgb = raw.getAsJsonObject();
            return integer(rgb, "r", 0, 0, 255) << 16 | integer(rgb, "g", 0, 0, 255) << 8
                    | integer(rgb, "b", 0, 0, 255);
        }
        return raw.getAsJsonPrimitive().isNumber() ? raw.getAsInt() & 0xffffff
                : Integer.parseInt(raw.getAsString().replaceFirst("^(#|0x)", ""), 16) & 0xffffff;
    }

    private static double[] triple(JsonElement raw, double[] fallback) {
        if (raw == null) { return fallback; }
        if (raw.isJsonObject()) {
            var row = raw.getAsJsonObject();
            return new double[]{row.get("l").getAsDouble(), row.get("a").getAsDouble(), row.get("b").getAsDouble()};
        }
        JsonArray row = array(raw, "color", 3);
        return new double[]{number(row.get(0), "color"), number(row.get(1), "color"), number(row.get(2), "color")};
    }

    private static double[] rgbLab(int rgb) {
        double r = linear(rgb >> 16 & 255), g = linear(rgb >> 8 & 255), b = linear(rgb & 255);
        double x = perceptual((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
        double y = perceptual(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
        double z = perceptual((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
        return new double[]{116 * y - 16, 500 * (x - y), 200 * (y - z)};
    }

    private static double linear(int channel) {
        double value = channel / 255.0;
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    }

    private static double perceptual(double value) {
        double delta = 6.0 / 29;
        return value > delta * delta * delta ? Math.cbrt(value) : value / (3 * delta * delta) + 4.0 / 29;
    }

    private static String inferShape(String id) {
        if (id.equals("minecraft:iron_bars")) return "pane";
        for (String shape : List.of("stairs", "slab", "fence_gate", "fence", "wall", "torch", "lantern", "carpet", "pane", "trapdoor", "door")) {
            if (id.endsWith("_" + shape) || id.endsWith(":" + shape)) { return shape; }
        }
        if (id.contains("sapling") || id.contains("flower") || id.endsWith("grass") || id.contains("fern")
                || id.contains("mushroom") && !id.endsWith("_block") || id.contains("tulip")
                || id.endsWith("dandelion") || id.endsWith("poppy") || id.endsWith("dead_bush") || id.endsWith("vine")) {
            return "cross";
        }
        return "full";
    }

    private static int defaultColor(String id) {
        if (id.contains("grass") || id.contains("leaves") || id.contains("moss")) { return 0x78a54c; }
        if (id.contains("dirt") || id.contains("oak")) { return 0x896540; }
        if (id.contains("sand")) { return 0xd9ce9c; }
        if (id.contains("water")) { return 0x3f76e4; }
        if (id.contains("snow") || id.contains("quartz")) { return 0xf0f5f5; }
        if (id.contains("lava")) { return 0xf67218; }
        return 0x808080;
    }

    private void fallback() {
        biomes.put(PLAINS, new Biome(0x91bd59, 0x77ab2f, 0x3f76e4));
        biomes.put("minecraft:forest", new Biome(0x79c05a, 0x59ae30, 0x3f76e4));
        biomes.put("minecraft:desert", new Biome(0xbfb755, 0xaea42a, 0x3f76e4));
        biomes.put("minecraft:swamp", new Biome(0x6a7039, 0x6a7039, 0x617b64));
        biomes.put("minecraft:badlands", new Biome(0x90814d, 0x9e814d, 0x3f76e4));
        biomes.put("minecraft:dark_forest", new Biome(0x507a32, 0x60a032, 0x3f76e4));
        biomes.put("minecraft:taiga", new Biome(0x86b783, 0x68a464, 0x3f76e4));
        biomes.put("minecraft:jungle", new Biome(0x59c93c, 0x30bb0b, 0x3f76e4));
        biomes.put("minecraft:warm_ocean", new Biome(0x8eb971, 0x71a74d, 0x43d5ee));
        biomes.put("minecraft:frozen_ocean", new Biome(0x80b497, 0x60a17b, 0x3938c9));
        for (String name : ("meadow river ocean deep_ocean lukewarm_ocean cold_ocean snowy_plains snowy_taiga savanna "
                + "savanna_plateau cherry_grove mangrove_swamp birch_forest flower_forest beach stony_shore "
                + "windswept_hills lush_caves dripstone_caves deep_dark mushroom_fields nether_wastes the_end").split(" ")) {
            biomes.putIfAbsent("minecraft:" + name, biomes.get(PLAINS));
        }
        for (String name : ("air cave_air void_air stone andesite granite diorite cobblestone mossy_cobblestone tuff deepslate "
                + "dirt coarse_dirt grass_block sand red_sand gravel clay mud snow snow_block ice packed_ice bedrock water lava "
                + "glass glass_pane tinted_glass bricks stone_bricks stone_brick_stairs stone_brick_slab cobblestone_wall "
                + "oak_planks oak_log oak_leaves oak_stairs oak_slab oak_fence oak_fence_gate oak_trapdoor oak_door "
                + "spruce_planks spruce_log spruce_leaves birch_planks birch_log birch_leaves jungle_leaves azalea_leaves "
                + "poppy dandelion short_grass grass tall_grass fern large_fern oak_sapling vine dead_bush "
                + "amethyst_block calcite obsidian basalt blackstone quartz_block sandstone terracotta moss_block white_concrete "
                + "white_wool white_carpet chest barrel furnace torch wall_torch lantern soul_lantern glowstone sea_lantern "
                + "redstone_lamp redstone_torch shroomlight jack_o_lantern campfire soul_torch").split(" ")) {
            blocks.put("minecraft:" + name, new JsonObject());
        }
        Map<String, Integer> lights = Map.ofEntries(Map.entry("lava", 15), Map.entry("torch", 14),
                Map.entry("wall_torch", 14), Map.entry("lantern", 15), Map.entry("soul_lantern", 10),
                Map.entry("glowstone", 15), Map.entry("sea_lantern", 15), Map.entry("redstone_lamp", 15),
                Map.entry("redstone_torch", 7), Map.entry("shroomlight", 15), Map.entry("jack_o_lantern", 15),
                Map.entry("campfire", 15), Map.entry("soul_torch", 10));
        lights.forEach((name, light) -> blocks.get("minecraft:" + name).addProperty("light_emission", light));
        for (String semantic : List.of("terrain", "mass", "frame", "roof", "accent")) {
            for (String suffix : List.of("", "_stairs", "_slab", "_wall")) {
                blocks.put("worldsmith:grey_" + semantic + suffix, new JsonObject());
            }
        }
        blocks.put("worldsmith:grey_guide", new JsonObject());
    }

    JsonObject search(JsonObject request) {
        String query = string(request, "query", "").toLowerCase(Locale.ROOT);
        String namespace = string(request, "mod_id", "");
        String shape = string(request, "shape", "any").toLowerCase(Locale.ROOT);
        int limit = integer(request, "limit", 64, 1, 512);
        JsonArray results = new JsonArray();
        int total = 0;
        for (String id : blocks.keySet()) {
            State block = state(id);
            if (!matches(block, query, namespace, shape)) { continue; }
            total++;
            if (results.size() < limit) {
                JsonObject entry = new JsonObject();
                entry.addProperty("id", id);
                entry.addProperty("shape", block.shape);
                String defaultState = string(blocks.get(id), "default_state", id);
                entry.addProperty("default_state", defaultState);
                results.add(entry);
            }
        }
        return listing("blocks", results, total);
    }

    JsonObject materials(JsonObject request) {
        String query = string(request, "query", "").toLowerCase(Locale.ROOT);
        String namespace = string(request, "mod_id", "");
        String shape = string(request, "shape", "any").toLowerCase(Locale.ROOT);
        int limit = integer(request, "limit", 2000, 1, 8192);
        boolean noGravity = bool(request, "exclude_gravity", true);
        boolean noEntities = bool(request, "exclude_block_entities", true);
        boolean noEmissive = bool(request, "exclude_emissive", false);
        boolean noTransparent = bool(request, "exclude_transparent", true);
        boolean fullOnly = bool(request, "full_cube_only", false);
        double minRoughness = number(request, "min_roughness", 0, 0, 1);
        double maxRoughness = number(request, "max_roughness", 1, minRoughness, 1);
        double maxChroma = number(request, "max_chroma", 200, 0, Double.MAX_VALUE);
        int minLight = integer(request, "min_light_emission", 0, 0, 15);
        int maxLight = integer(request, "max_light_emission", 15, minLight, 15);
        double[] rgbTarget = triple(value(request, "rgb", "target_rgb"), null);
        double[] labTarget = triple(value(request, "lab", "target_lab", "cielab"), null);
        double rgbDistance = number(request, "max_rgb_distance", 0, 0, 1000);
        double labDistance = number(request, "max_lab_distance", 0, 0, 1000);
        JsonArray results = new JsonArray();
        int total = 0;
        for (String id : blocks.keySet()) {
            State block = state(id);
            double[] rgb = {block.rgb >> 16 & 255, block.rgb >> 8 & 255, block.rgb & 255};
            double chroma = Math.hypot(block.lab[1], block.lab[2]);
            if (!matches(block, query, namespace, shape) || noGravity && block.gravity || noEntities && block.entity
                    || noEmissive && block.emission > 0 || noTransparent && !block.occludes || fullOnly && !block.full
                    || block.roughness < minRoughness || block.roughness > maxRoughness || chroma > maxChroma
                    || block.emission < minLight || block.emission > maxLight || !near(rgb, rgbTarget, rgbDistance)
                    || !near(block.lab, labTarget, labDistance)) {
                continue;
            }
            total++;
            if (results.size() < limit) {
                JsonObject entry = new JsonObject();
                entry.addProperty("id", id);
                entry.addProperty("shape", block.shape);
                entry.add("rgb", Grid.xyz((int) rgb[0], (int) rgb[1], (int) rgb[2]));
                JsonArray lab = new JsonArray(3);
                for (double component : block.lab) { lab.add(component); }
                entry.add("lab", lab);
                entry.addProperty("chroma", chroma);
                entry.addProperty("roughness", block.roughness);
                entry.addProperty("light_emission", block.emission);
                entry.addProperty("is_full_cube", block.full);
                entry.addProperty("is_gravity", block.gravity);
                entry.addProperty("has_block_entity", block.entity);
                results.add(entry);
            }
        }
        JsonObject out = listing("materials", results, total);
        out.addProperty("source", fromAssets ? "sim_asset_catalog" : "sim_vanilla_fallback");
        return out;
    }

    private static boolean near(double[] actual, double[] target, double max) {
        if (target == null) { return true; }
        double dx = actual[0] - target[0], dy = actual[1] - target[1], dz = actual[2] - target[2];
        return dx * dx + dy * dy + dz * dz <= max * max;
    }

    private static boolean matches(State block, String query, String namespace, String shape) {
        return (namespace.isEmpty() || block.id.startsWith(namespace + ":")) && block.id.contains(query)
                && (shape.isEmpty() || shape.equals("any") || shape.equals("all") || shape.equals(block.shape));
    }

    static JsonObject listing(String key, JsonArray values, int total) {
        JsonObject out = ok();
        out.add(key, values);
        out.addProperty("count", values.size());
        out.addProperty("total", total);
        return out;
    }
}
