package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

/** Standalone journal round trip against a temporary world. Run with java -ea. */
public final class SelectionHistoryTest {
    private static final String DIM = "minecraft:overworld";
    private static final UUID PLAYER = UUID.randomUUID();
    private static String snapshot;
    private static Path world;
    private static Path dir;
    private interface Action { void run() throws Exception; }

    private static void reject(String reason, Action action) throws Exception {
        try {
            action.run();
            throw new AssertionError("Expected " + reason);
        } catch (IllegalArgumentException ex) {
            if (!ex.getMessage().contains(reason)) throw ex;
        }
    }

    private static String revision() throws Exception {
        return (String)SelectionHistory.list(world, snapshot).get("revision");
    }

    private static JsonObject plan(int x, String before, String after) {
        JsonObject p = JsonParser.parseString("""
                {"dimension":"minecraft:overworld","min":[0,0,0],"max":[200,1,1],"job":"old","wishOwner":"old",
                 "title":"House","animation":"fast","terrain":true}
                """).getAsJsonObject();
        p.addProperty("id", UUID.randomUUID().toString());
        p.add("changes", JsonParser.parseString("[[" + x + ",0,0,\"minecraft:" + before + "\",\"minecraft:" + after + "\"]]"));
        return p;
    }

    private static String write(JsonObject p, String action) throws Exception {
        String id = p.get("id").getAsString();
        Files.writeString(dir.resolve(id + ".json"), p.toString());
        SelectionHistory.committed(world, snapshot, "Builder", action, id, p, "fast");
        return id;
    }

    private static void undo(String top) throws Exception {
        JsonObject request = SelectionHistory.prepare(world, snapshot, PLAYER, "undo", revision());
        assert request.size() == 1 && request.get("id").getAsString().equals(top);
        Files.move(dir.resolve(top+".json"), dir.resolve(top+".undone.json"));
        SelectionHistory.committed(world, snapshot, "Builder", "undo", top, request, "fast");
    }

    private static void verify() throws Exception {
        var actor = new SharedSelections.Actor(PLAYER, false);
        var label = JsonParser.parseString("{\"name\":\"A\",\"path\":[\"B\"]}").getAsJsonObject();
        var original = SharedSelections.save(world, actor, "Builder", label,
                Map.of("dimension", DIM, "min",new int[3], "max",new int[]{200,1,1}),List.of());
        snapshot = (String)original.get("id");
        assert SelectionHistory.list(world,snapshot).get("cursor").equals(0);
        String empty = revision();
        RegionLocks.lock(PLAYER, "Builder", original);
        reject("nothing", () -> SelectionHistory.prepare(world, snapshot, PLAYER, "undo", empty));
        String a = write(plan(1, "air", "stone"), "build");
        String b = write(plan(1, "stone", "glass"), "build");
        reject("version", () -> SelectionHistory.prepare(world, snapshot, PLAYER, "undo", empty));
        reject("lease", () -> SelectionHistory.prepare(world, snapshot, UUID.randomUUID(), "undo", revision()));
        reject("stack top", () -> SelectionHistory.verifyUndo(world, snapshot, a));
        SelectionHistory.verifyUndo(world, snapshot, b);
        undo(b);
        var state = SelectionHistory.list(world, snapshot);
        assert state.get("cursor").equals(1) && state.get("canRedo").equals(true);
        assert state.get("canUndo").equals(true) && !state.toString().contains(b);
        var net = SelectionHistory.diff(world, snapshot, 0,2);
        assert net.get("added").equals(1);
        assert net.get("materials").equals(List.of(Map.of("state","minecraft:glass","delta",1)));
        assert SelectionHistory.diff(world,snapshot,2,0).get("removed").equals(1);
        assert SelectionHistory.diff(world,snapshot,1,2).get("changed").equals(1);
        reject("invalid version", () -> SelectionHistory.diff(world,snapshot,0,3));

        var redo = SelectionHistory.prepare(world, snapshot, PLAYER, "redo", revision());
        assert !redo.has("job") && !redo.has("wishOwner") && redo.get("terrain").getAsBoolean();
        assert redo.get("animation").getAsString().equals("fast");
        String c = write(redo, "redo");
        assert !c.equals(b);
        undo(c);
        undo(a);
        assert SelectionHistory.list(world,snapshot).get("cursor").equals(0);

        var branch = plan(0,"air","stone");
        for (int x=1; x<=100; x++) branch.getAsJsonArray("changes").add(plan(x,"air","stone").getAsJsonArray("changes").get(0));
        String d = write(branch, "build");
        assert ((List<?>)SelectionHistory.diff(world,snapshot,0,1).get("samples")).size() == 100;
        assert !((boolean)SelectionHistory.list(world,snapshot).get("canRedo"));
        reject("nothing", () -> SelectionHistory.prepare(world,snapshot,PLAYER,"redo",revision()));
        Files.delete(dir.resolve(d+".json"));
        reject("journal not found", () -> SelectionHistory.prepare(world,snapshot,PLAYER,"undo",revision()));
        RegionLocks.release(PLAYER);
        label.addProperty("id", snapshot);
        label.addProperty("version",(String)original.get("version"));
        label.addProperty("replace",true);
        var moved = SharedSelections.save(world, actor, "Builder", label,
                Map.of("dimension",DIM,"min",new int[3],"max",new int[]{1,1,1}),List.of());
        RegionLocks.lock(PLAYER, "Builder", moved);
        reject("nothing", () -> SelectionHistory.verifyUndo(world,snapshot,d));
        assert SelectionHistory.list(world,snapshot).get("cursor").equals(0);
    }

    public static void main(String[] args) throws Exception {
        if (!SelectionHistoryTest.class.desiredAssertionStatus()) throw new AssertionError("Use -ea");
        world = Files.createTempDirectory("history-test");
        dir = Files.createDirectory(world.resolve("archivox-history"));
        try {
            verify();
            System.out.println("SelectionHistoryTest passed");
        } finally {
            RegionLocks.clear();
            try (var files = Files.walk(world)) {
                for (var file : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
            }
        }
    }
}
