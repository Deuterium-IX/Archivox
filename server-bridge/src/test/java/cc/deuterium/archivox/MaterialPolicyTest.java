package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** Standalone test, run with java -ea on the bridge + NeoForge classpath. */
public final class MaterialPolicyTest {
    private interface Action { void run() throws Exception; }

    private static void reject(String fragment, Action action) throws Exception {
        try {
            action.run();
            throw new AssertionError("Expected rejection: " + fragment);
        } catch (IllegalArgumentException e) {
            if (!e.getMessage().contains(fragment)) throw e;
        }
    }

    private static JsonObject set(MaterialPolicy policy, String key, String value, boolean enabled) {
        var body = new JsonObject();
        body.addProperty("revision",policy.revision());
        body.addProperty(key,value);
        body.addProperty("enabled",enabled);
        return body;
    }

    private static void verify(Path world) throws Exception {
        UUID actor = UUID.randomUUID();
        var initial = MaterialPolicy.update(world,actor,new JsonObject());
        var stone = set(initial,"block","minecraft:stone",false);
        var one = MaterialPolicy.update(world,actor,stone);
        assert one.equals(MaterialPolicy.read(world,actor));
        assert MaterialPolicy.read(world,UUID.randomUUID()).equals(initial);
        assert MaterialPolicy.read(world.resolve("another"),actor).equals(initial);
        assert one.describe(List.of("minecraft:stone")).get("disabledBlocks").equals(List.of("minecraft:stone"));
        reject("revision conflict", () -> MaterialPolicy.update(world,actor,stone));
        reject("Material disabled: minecraft:stone", () -> one.check("minecraft:stone"));
        reject("Material disabled: minecraft:stone", () -> one.check("framedblocks:framed_slope[camo=stone,facing=east,half=bottom]"));
        one.check("minecraft:stone_bricks");
        var two = MaterialPolicy.update(world,actor,set(one,"mod","minecraft",false));
        two.check("minecraft:air");
        reject("Material disabled", () -> two.check("minecraft:oak_stairs[facing=west]"));
        reject("Material disabled", () -> two.check("framedblocks:framed_slope[camo=glass,facing=east,half=bottom]"));
        var three = MaterialPolicy.update(world,actor,set(two,"mod","minecraft",true));
        three.check("minecraft:glass");
        reject("Material disabled", () -> three.check("minecraft:stone"));
        reject("Invalid material id", () -> MaterialPolicy.update(world,actor,set(three,"block","minecraft:air",false)));
        reject("Invalid material id", () -> MaterialPolicy.update(world,actor,set(three,"block","other:../../data",false)));
        var forged = set(three,"mod","test",false);
        forged.addProperty("uuid",UUID.randomUUID().toString());
        reject("Invalid material preference", () -> MaterialPolicy.update(world,actor,forged));
        assert MaterialPolicy.read(world,actor).equals(three);
    }

    public static void main(String[] args) throws Exception {
        Path world = Files.createTempDirectory("archivox-material-test-");
        try {
            verify(world);
        } finally {
            try (var tree = Files.walk(world)) {
                for (Path file : tree.sorted(Comparator.reverseOrder()).toList()) Files.delete(file);
            }
        }
    }
}
