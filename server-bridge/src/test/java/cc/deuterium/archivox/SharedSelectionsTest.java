package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Standalone test, run with java -ea on the bridge + NeoForge classpath. */
public final class SharedSelectionsTest {
    private interface Action { void run() throws Exception; }

    private static void reject(String fragment, Action action) throws Exception {
        try {
            action.run();
            throw new AssertionError("Expected rejection: " + fragment);
        } catch (IllegalArgumentException e) {
            if (!e.getMessage().contains(fragment)) throw e;
        }
    }

    private static Map<String,Object> area(int x) {
        return Map.of("min", new int[]{x, 1, 1}, "max", new int[]{x, 2, 1}, "dimension", "minecraft:overworld");
    }

    private static List<Object[]> blocks(int x, String state) {
        return List.<Object[]>of(new Object[]{x, 1, 1, state});
    }

    private static Object[] first(Path world, String id) throws Exception {
        return (Object[]) ((List<?>)SharedSelections.snapshot(world, id).get("blocks")).getFirst();
    }

    private static void verify(Path world) throws Exception {
        var owner = new SharedSelections.Actor(UUID.randomUUID(), false);
        var guest = new SharedSelections.Actor(UUID.randomUUID(), false);
        var op = new SharedSelections.Actor(guest.id(), true);
        JsonObject initial = JsonParser.parseString("{\"name\":\"Old\",\"path\":[\"A\"]}").getAsJsonObject();
        var saved = SharedSelections.save(world, owner, "A", initial, area(1), blocks(1,"minecraft:stone"));
        String id = (String) saved.get("id");

        // Recreate a pre-versioning index and verify that it upgrades on the first write.
        Path index = world.resolve("archivox-selections/index.json");
        var legacy = JsonParser.parseString(Files.readString(index)).getAsJsonArray();
        for (var key : List.of("updatedAt", "version", "dataId")) legacy.get(0).getAsJsonObject().remove(key);
        Files.writeString(index, legacy.toString());
        var row = SharedSelections.get(world, id);
        assert owner.canManage(row) && op.canManage(row) && !guest.canManage(row);
        assert row.get("updatedAt").equals(saved.get("createdAt"));
        assert first(world, id)[3].equals("minecraft:stone");

        JsonObject edit = JsonParser.parseString("{\"name\":\"House\",\"path\":[\"A\",\"B\"],\"replace\":false}").getAsJsonObject();
        edit.addProperty("id", id);
        edit.addProperty("version", (String) row.get("version"));
        reject("owner", () -> SharedSelections.rename(world, guest, edit));
        reject("owner", () -> SharedSelections.delete(world, guest, edit));
        reject("owner", () -> SharedSelections.save(world, guest, "B", edit, area(1), List.of()));
        var forged = edit.deepCopy();
        forged.addProperty("canManage", true);
        forged.addProperty("onlineOperator", true);
        reject("owner", () -> SharedSelections.rename(world, guest, forged));
        var renamed = SharedSelections.rename(world, op, edit);
        assert renamed.get("path").equals(List.of("A","B"));
        assert renamed.get("name").equals("House");
        assert first(world, id)[3].equals("minecraft:stone");
        reject("version", () -> SharedSelections.delete(world, owner, edit));
        reject("version", () -> SharedSelections.rename(world, owner, edit));
        reject("version", () -> SharedSelections.save(world, owner, "A", edit, area(1), List.of()));

        var refresh = new JsonObject();
        refresh.addProperty("id", id);
        refresh.addProperty("version", (String) renamed.get("version"));
        reject("owner", () -> SharedSelections.manageable(world, guest, refresh));
        for (String field : List.of("name", "path", "min", "max", "dimension", "replace", "ownerUuid", "blocks")) {
            var injected = refresh.deepCopy();
            injected.addProperty(field, "forged");
            reject("Unexpected", () -> SharedSelections.refresh(world, injected, List.of()));
        }
        reject("outside", () -> SharedSelections.refresh(world, refresh, blocks(2,"minecraft:dirt")));
        assert first(world, id)[3].equals("minecraft:stone");
        var updated = SharedSelections.refresh(world, refresh, blocks(1,"minecraft:dirt"));
        assert updated.get("ownerUuid").equals(owner.id().toString());
        assert updated.get("ownerName").equals("A");
        assert updated.get("dimension").equals("minecraft:overworld");
        assert ((int[])updated.get("min"))[0] == 1;
        reject("version", () -> SharedSelections.refresh(world, refresh, List.of()));
        assert first(world, id)[3].equals("minecraft:dirt");
        assert updated.get("name").equals("House");
        assert updated.get("createdAt").equals(saved.get("createdAt"));
        assert !updated.get("version").equals(renamed.get("version"));
        edit.addProperty("version", (String)updated.get("version"));
        edit.addProperty("replace", true);
        reject("outside", () -> SharedSelections.save(world, owner, "A", edit, area(2), blocks(1,"minecraft:glass")));
        assert first(world, id)[3].equals("minecraft:dirt");
        var moved = SharedSelections.save(world, op, "Operator", edit, area(2), blocks(2,"minecraft:glass"));
        assert moved.get("ownerUuid").equals(owner.id().toString());
        assert moved.get("ownerName").equals("A");
        assert owner.canManage(moved) && op.canManage(moved) && !guest.canManage(moved);
        assert first(world, id)[0].equals(2);
        assert first(world, id)[3].equals("minecraft:glass");
        edit.addProperty("version", (String)moved.get("version"));
        reject("owner", () -> SharedSelections.delete(world, guest, edit));
        SharedSelections.delete(world, op, edit);
        reject("not found", () -> SharedSelections.snapshot(world, id));
        assert SharedSelections.list(world).isEmpty();
        try (var files = Files.list(index.getParent())) {
            assert files.toList().equals(List.of(index));
        }
    }

    public static void main(String[] args) throws Exception {
        if (!SharedSelectionsTest.class.desiredAssertionStatus()) throw new AssertionError("Use -ea");
        Path world = Files.createTempDirectory("archivox-selection-test");
        try {
            verify(world);
            System.out.println("SharedSelectionsTest passed");
        } finally {
            try (var files = Files.walk(world)) {
                for (var file : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
            }
        }
    }
}
