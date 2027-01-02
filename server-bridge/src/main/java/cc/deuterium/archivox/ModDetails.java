package cc.deuterium.archivox;

import java.lang.reflect.Method;
import java.util.Set;
import java.util.regex.Pattern;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;

/** Wire format for optional mods. No block entity data ever crosses this interface. */
final class ModDetails {
    private static final String FURNITURE = "another_furniture:(?:spruce|dark_oak|oak)_(?:chair|table|bench)";
    private static final String FACING = "facing=(north|east|south|west)";
    private static final Pattern PIECE = Pattern.compile(FURNITURE + "\\[" + FACING + "\\]");
    private static final Pattern COVER = Pattern.compile("(framedblocks:framed_(slope|panel))\\[camo=([a-z_]+),"
        + FACING + "(?:,half=(bottom|top))?\\]");
    private static final Set<String> CAMOS = Set.of("deepslate_tiles", "deepslate_bricks", "stone_bricks",
        "quartz_block", "smooth_quartz", "spruce_planks", "dark_oak_planks", "oak_planks", "bricks",
        "cobblestone", "polished_deepslate");

    static boolean furniture(String name) { return PIECE.matcher(name).matches(); }

    static java.util.List<String> installed() {
        var result = new java.util.ArrayList<String>();
        for (String wood : new String[]{"oak", "spruce", "dark_oak"}) {
            for (String piece : new String[]{"chair", "table", "bench"}) {
                String id = "another_furniture:" + wood + "_" + piece;
                BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse(id)).ifPresent(block -> {
                    BlockState state = block.defaultBlockState();
                    if (!state.hasBlockEntity() && !state.isRandomlyTicking() && state.getFluidState().isEmpty()
                            && state.hasProperty(BlockStateProperties.HORIZONTAL_FACING)) result.add(id);
                });
            }
        }
        for (String shape : new String[]{"slope", "panel"}) {
            String id = "framedblocks:framed_" + shape;
            if (BuiltInRegistries.BLOCK.containsKey(ResourceLocation.parse(id))) result.add(id);
        }
        return result;
    }

    static String furnitureName(BlockState state, String raw) {
        if (!raw.startsWith("another_furniture:") || !state.hasProperty(BlockStateProperties.HORIZONTAL_FACING)) return raw;
        var facing = state.getValue(BlockStateProperties.HORIZONTAL_FACING);
        String name = BuiltInRegistries.BLOCK.getKey(state.getBlock()) + "[facing=" + facing + "]";
        return furniture(name) && state.getBlock().defaultBlockState()
            .setValue(BlockStateProperties.HORIZONTAL_FACING, facing) == state ? name : raw;
    }

    record Cover(String wire, String vanillaState, Object container) {
        void apply(ServerLevel level, BlockPos pos) {
            try {
                Object be = level.getBlockEntity(pos);
                if (!api.entity.isInstance(be)) throw new IllegalStateException("Frame entity missing");
                api.set.invoke(be, container, false);
                if (!wire.equals(read(level, pos, level.getBlockState(pos)))) {
                    throw new IllegalStateException("Frame readback failed at " + pos.toShortString());
                }
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("Cannot apply framed cover at " + pos.toShortString(), e);
            }
        }
    }

    // Keep the bridge usable without FramedBlocks. Resolve only the expected
    // 10.6 API and use its registered factory's own recipe validation.
    private static Api api;
    private static final class Api {
        final Class<?> entity, simple;
        final Method factory, make, get, set, state, glowing, intangible, reinforced;
        Api(ClassLoader loader) throws ReflectiveOperationException {
            String root = "xfacthd.framedblocks.";
            entity = loader.loadClass(root + "api.block.blockentity.FramedBlockEntity");
            simple = loader.loadClass(root + "api.camo.block.SimpleBlockCamoContainer");
            var container = loader.loadClass(root + "api.camo.CamoContainer");
            var factories = loader.loadClass(root + "common.data.camo.CamoContainerFactories");
            var blockFactory = loader.loadClass(root + "api.camo.block.SimpleBlockCamoContainerFactory");
            factory = factories.getMethod("findCamoFactory", ItemStack.class);
            make = blockFactory.getMethod("applyCamoInCraftingRecipe", ItemStack.class);
            state = simple.getMethod("getState");
            get = entity.getMethod("getCamo");
            set = entity.getMethod("setCamo", container, boolean.class);
            glowing = entity.getMethod("isGlowing");
            intangible = entity.getMethod("isMarkedIntangible");
            reinforced = entity.getMethod("isReinforced");
        }
    }

    static Cover parse(String wire) {
        var match = COVER.matcher(wire);
        if (!match.matches() || !CAMOS.contains(match.group(3)) || match.group(2).equals("slope") != (match.group(5)!=null))
            throw new IllegalArgumentException("Invalid frame specification");
        var block = BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse(match.group(1)))
            .orElseThrow(() -> new IllegalArgumentException("FramedBlocks is not installed"));
        String state = match.group(1) + "[facing=" + match.group(4)
            + (match.group(5)==null ? "" : ",type=" + match.group(5)) + "]";
        var material = BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse("minecraft:" + match.group(3))).orElseThrow();
        ItemStack stack = new ItemStack(material);
        try {
            if (api == null) api = new Api(block.getClass().getClassLoader());
            Object factory = api.factory.invoke(null, stack);
            if (factory == null) throw new IllegalArgumentException("No factory for " + wire);
            Object cover = api.make.invoke(factory, stack);
            if (!api.simple.isInstance(cover) || api.state.invoke(cover) != material.defaultBlockState())
                throw new IllegalArgumentException("Invalid framed material " + wire);
            return new Cover(wire, state, cover);
        } catch (ReflectiveOperationException | LinkageError e) {
            throw new IllegalStateException("FramedBlocks API unavailable: " + e, e);
        }
    }

    // Only the mod-managed solid flag can differ from the default shape.
    static String read(ServerLevel level, BlockPos pos, BlockState state) {
        String id = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
        boolean slope = id.equals("framedblocks:framed_slope");
        if ((!slope && !id.equals("framedblocks:framed_panel")) || !state.getFluidState().isEmpty()) return null;
        try {
            if (api == null) api = new Api(state.getBlock().getClass().getClassLoader());
            Object be = level.getBlockEntity(pos);
            if (!api.entity.isInstance(be) || (boolean)api.glowing.invoke(be) || (boolean)api.intangible.invoke(be)
                    || (boolean)api.reinforced.invoke(be)) return null;
            Object container = api.get.invoke(be);
            if (!api.simple.isInstance(container)) return null;
            BlockState material = (BlockState)api.state.invoke(container);
            String camo = Region.describe(material);
            if (!camo.startsWith("minecraft:") || !CAMOS.contains(camo.substring(10))) return null;
            String facing = null, half = null;
            for (var property : state.getProperties()) {
                String key = property.getName(), value = state.getValue(property).toString().toLowerCase(java.util.Locale.ROOT);
                if (key.equals("facing")) facing = value;
                else if (key.equals("type")) half = value;
                else if (!key.equals("solid") && !state.getValue(property).equals(state.getBlock().defaultBlockState().getValue(property))) return null;
            }
            String wire = id + "[camo=" + camo.substring(10) + ",facing=" + facing + (slope ? ",half=" + half : "") + "]";
            return COVER.matcher(wire).matches() ? wire : null;
        } catch (ReflectiveOperationException | LinkageError e) {
            return null;
        }
    }
}
