import cc.deuterium.archivox.fx.ConstructionBatch.Entry;
import com.google.gson.JsonParser;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Standalone smoke tests against the built client JAR without starting Minecraft. */
public final class AnimationJarTest {
    public static void main(String[] args) throws Exception {
        Class<?> mod = Class.forName("cc.deuterium.archivox.animation.AnimationMod");
        var budget = mod.getDeclaredMethod("budget", int.class);
        budget.setAccessible(true);
        for (int[] pair : new int[][]{{0,12}, {19,12}, {20,32}, {34,32}, {35,64}, {54,64}, {55,128}, {240,128}}) {
            assert (int) budget.invoke(null, pair[0]) == pair[1];
        }
        var cls = Class.forName(mod.getName() + "$Flight");
        var ctor = cls.getDeclaredConstructors()[0];
        var offset = cls.getDeclaredMethod("offset", double.class);
        ctor.setAccessible(true);
        offset.setAccessible(true);
        for (int height = 1; height <= 7; height++) for (int duration : new int[]{8,16}) {
            // The trajectory depends only on height and time, independent of the game registry.
            var entry = new Entry(null, null, height);
            var down = ctor.newInstance(UUID.randomUUID(), entry, false, 0, duration);
            var up = ctor.newInstance(UUID.randomUUID(), entry, true, 0, duration);
            double previous = 0;
            for (double t = -1; t <= duration + 1; t += .125) {
                double y = (double) offset.invoke(up, t);
                assert y >= previous && y >= 0 && y <= height;
                assert Math.abs(height - y - (double) offset.invoke(down, t)) < 1e-7;
                previous = y;
            }
            assert previous == height;
        }
        for (String language : new String[]{"zh_cn", "en_us"}) {
            var stream = mod.getResourceAsStream("/assets/archivox_animation/lang/" + language + ".json");
            try (var reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                var text = JsonParser.parseReader(reader).getAsJsonObject();
                for (String key : new String[]{"on", "off", "status.on", "status.off"}) {
                    assert !text.get("archivox_animation." + key).getAsString().isBlank();
                }
            }
        }
        System.out.println("PASS animation budgets, flight offsets and command translations");
    }
}
