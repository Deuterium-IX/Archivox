package cc.deuterium.archivox.camera;

import com.google.gson.GsonBuilder;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.language.I18n;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.CreativeModeTabs;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.properties.Property;
import net.neoforged.fml.ModList;

/** Read-only registry snapshot using the active language, feature flags and synced tags. */
final class ClientCatalog {
    private final Map<Block,Set<String>> tabs = new HashMap<>();
    private final Map<Item,Set<String>> itemTabs = new HashMap<>();
    private final List<Map<String,Object>> blocks = new ArrayList<>();
    private final List<Map<String,String>> mods = new ArrayList<>();
    private final Iterator<Block> cursor = BuiltInRegistries.BLOCK.iterator();
    private final String language;

    ClientCatalog(Minecraft mc) {
        language = mc.getLanguageManager().getSelected();
        for (var mod : ModList.get().getMods()) {
            mods.add(Map.of("id",mod.getModId(),"name",mod.getDisplayName(),
                    "version",mod.getVersion().toString(),"description",text(mod.getDescription(),2000)));
        }
        // Use ordinary-player creative categories, excluding inventory, saved hotbars and search.
        CreativeModeTabs.tryRebuildTabContents(mc.level.enabledFeatures(),false,mc.level.registryAccess());
        for (var tab : CreativeModeTabs.tabs()) {
            if (tab.getType() != CreativeModeTab.Type.CATEGORY) continue;
            String name = tab.getDisplayName().getString();
            for (var stack : tab.getDisplayItems()) {
                Item item = stack.getItem();
                if (item == Items.AIR) continue;
                itemTabs.computeIfAbsent(item, key -> new LinkedHashSet<>()).add(name);
                if (item instanceof BlockItem bi) tabs.computeIfAbsent(bi.getBlock(), key -> new LinkedHashSet<>()).add(name);
            }
        }
    }

    private static String text(String value, int max) {
        return value == null ? "" : value.substring(0,Math.min(max,value.length())).strip();
    }

    private static <T extends Comparable<T>> List<String> options(Property<T> property) {
        return property.getPossibleValues().stream().map(property::getName).toList();
    }

    private static <T extends Comparable<T>> String initial(Block block, Property<T> property) {
        return property.getName(block.defaultBlockState().getValue(property));
    }

    private Map<String,Object> describe(Block block) {
        var row = new LinkedHashMap<String,Object>();
        String id = BuiltInRegistries.BLOCK.getKey(block).toString();
        row.put("id",id);
        Item item = block.asItem();
        String key = block.getDescriptionId();
        String itemKey = item == Items.AIR ? key : item.getDescriptionId();
        row.put("name",I18n.exists(key) ? I18n.get(key) : I18n.exists(itemKey) ? I18n.get(itemKey) : id);
        row.put("translationKey",key);
        if (item != Items.AIR) row.put("item",BuiltInRegistries.ITEM.getKey(item).toString());
        row.put("tabs",tabs.getOrDefault(block,itemTabs.getOrDefault(item,Set.of())));
        for (String suffix : List.of(".description",".desc",".tooltip",".tooltip.summary",".tooltip.0")) {
            String desc = I18n.exists(key+suffix) ? key+suffix : itemKey+suffix;
            if (I18n.exists(desc)) {
                row.put("description",text(I18n.get(desc),600));
                break;
            }
        }
        var state = block.defaultBlockState();
        var properties = new LinkedHashMap<String,List<String>>();
        var defaults = new LinkedHashMap<String,String>();
        for (var property : state.getProperties()) {
            properties.put(property.getName(), options(property));
            defaults.put(property.getName(), initial(block, property));
        }
        row.put("properties",properties);
        row.put("defaults",defaults);
        row.put("tags",state.getTags().map(t -> t.location().toString()).sorted().toList());
        row.put("blockEntity",state.hasBlockEntity());
        row.put("light",state.getLightEmission());
        row.put("solid",state.isSolid());
        row.put("fluid",!state.getFluidState().isEmpty());
        row.put("randomTick",state.isRandomlyTicking());
        row.put("render",state.getRenderShape().name());
        row.put("kind",block.getClass().getSimpleName());
        return row;
    }

    boolean advance(Path directory) throws IOException {
        long deadline = System.nanoTime()+12_000_000;
        while (cursor.hasNext()) {
            blocks.add(describe(cursor.next()));
            if (System.nanoTime() >= deadline) return false;
        }
        Path tmp = directory.resolve("catalog.tmp");
        try (var writer = Files.newBufferedWriter(tmp)) {
            new GsonBuilder().disableHtmlEscaping().create().toJson(
                    Map.of("language",language,"blocks",blocks,"mods",mods),writer);
        }
        Files.move(tmp,directory.resolve("catalog.json"),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        return true;
    }
}
