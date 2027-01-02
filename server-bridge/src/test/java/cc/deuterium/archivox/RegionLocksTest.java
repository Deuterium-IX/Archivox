package cc.deuterium.archivox;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import net.minecraft.core.BlockPos;

/** Standalone test, run with java -ea on the bridge + NeoForge classpath. */
public final class RegionLocksTest {
    private static final String DIM = "minecraft:overworld";
    private static final String OTHER = "minecraft:the_nether";

    private static Map<String,Object> area(String dim, int x) {
        var result = new HashMap<String,Object>();
        result.put("dimension", dim);
        result.put("id", UUID.randomUUID().toString());
        result.put("min", new int[]{x, 2, -4});
        result.put("max", new int[]{x+3, 3, 5});
        return result;
    }

    private static void reject(Runnable action) {
        try {
            action.run();
            throw new AssertionError("Expected rejection");
        } catch (IllegalArgumentException expected) {
            assert !expected.getMessage().isBlank();
        }
    }

    private static Map<?,?> visible(UUID actor, Map<String,Object> row) {
        var result = new HashMap<>(row);
        RegionLocks.describe(actor, result);
        return (Map<?,?>)result.get("lock");
    }

    public static void main(String[] args) {
        if (!RegionLocksTest.class.desiredAssertionStatus()) throw new AssertionError("Use -ea");
        var a = UUID.randomUUID();
        var b = UUID.randomUUID();
        var row = area(DIM, -1);
        var live = new HashMap<>(row);
        live.remove("id");
        reject(() -> RegionLocks.lock(a, "A", live));
        var min = new BlockPos(-1,2,-4);
        var max = new BlockPos(2,3,5);
        var outside = new BlockPos(3,3,5);
        var snapshot = (String)row.get("id");
        var second = area(DIM, -1);
        long now = System.currentTimeMillis();
        var lock = RegionLocks.acquire(a, "A", row, now);
        String id = (String)lock.get("leaseId");
        assert (long)lock.get("expiresAt") == now + 120_000L;
        assert lock.equals(visible(a, row));
        for (var view : new Map<?,?>[]{visible(b, row), visible(a, live), visible(a, second), visible(a, area(DIM, 2))}) {
            assert !view.containsKey("leaseId") && Boolean.FALSE.equals(view.get("mine"));
            assert "A".equals(view.get("holder"));
        }
        assert visible(b, area(OTHER, 0)) == null;
        assert visible(b, area(DIM, 3)) == null;
        reject(() -> RegionLocks.lock(a, "A", second));
        reject(() -> RegionLocks.lock(a, "A", area(DIM, 12)));
        reject(() -> RegionLocks.lock(b, "B", area(DIM, 2)));
        reject(() -> RegionLocks.manage(b, id, false));
        reject(() -> RegionLocks.manage(b, id, true));
        reject(() -> RegionLocks.manage(a, "forged", false));
        assert id.equals(RegionLocks.lock(a, "A", row).get("leaseId"));
        assert id.equals(RegionLocks.manage(a, id, true).get("leaseId"));
        RegionLocks.lock(b, "B", area(OTHER, -1));
        RegionLocks.release(b);
        RegionLocks.lock(b, "B", area(DIM, 3));
        RegionLocks.release(b);
        for (BlockPos p : new BlockPos[]{min,max}) {
            RegionLocks.check(a.toString(), DIM, p);
            RegionLocks.requireHeld(a, DIM, p, snapshot);
            reject(() -> RegionLocks.requireHeld(a, DIM, p, (String)second.get("id")));
            reject(() -> RegionLocks.requireHeld(b, DIM, p));
            reject(() -> RegionLocks.check(b.toString(), DIM, p));
            reject(() -> RegionLocks.check("console", DIM, p));
        }
        RegionLocks.check("console", DIM, outside);
        RegionLocks.check("console", OTHER, min);
        reject(() -> RegionLocks.requireHeld(a, OTHER, min));
        reject(() -> RegionLocks.requireHeld(a, DIM, outside));
        RegionLocks.requireWritable(a, row, false);
        reject(() -> RegionLocks.requireWritable(a, row, true));
        reject(() -> RegionLocks.requireWritable(b, row, false));
        reject(() -> RegionLocks.requireWritable(b, area(DIM,2), false));
        RegionLocks.manage(a, id, false);
        assert visible(b, row) == null;
        reject(() -> RegionLocks.manage(a, id, true));
        RegionLocks.acquire(a, "A", row, now);
        RegionLocks.acquire(b, "B", row, now + 120_000L);
        assert Boolean.TRUE.equals(visible(b, row).get("mine"));
        reject(() -> RegionLocks.requireHeld(a, DIM, min));
        RegionLocks.clear();
        assert visible(a, row) == null;
        System.out.println("RegionLocksTest passed");
    }
}
