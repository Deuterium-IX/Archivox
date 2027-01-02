package cc.deuterium.archivox;

/** Run with java -ea. Simulates load transitions without stalling a live server. */
public final class ConstructionPaceTest {
    public static void main(String[] args) {
        var fast = new ConstructionPace("fast", 5000, 256);
        assert fast.advance(0, 5000, false, 24_999_999L) == 256;
        assert fast.advance(0, 5000, false, 25_000_000L) == 128;
        assert fast.advance(0, 5000, false, 35_000_000L) == 64;
        assert fast.advance(0, 5000, false, 45_000_000L) == 0;
        assert fast.advance(0, 5000, false, 40_000_000L) == 0;
        assert fast.advance(0, 5000, false, 39_999_999L) == 64;
        assert fast.heldTicks == 2 && fast.limitedTicks == 3;
        for (String mode : new String[]{"dynamic","cinematic"}) {
            var pace = new ConstructionPace(mode, 600, 256);
            int delay = mode.equals("dynamic") ? 8 : 16;
            int rate = mode.equals("dynamic") ? 12 : 4;
            for (int t = 0; t < delay; t++) assert pace.advance(0, 600, false, 1) == 0;
            assert pace.advance(0, 600, false, 1) == rate;
            assert pace.advance(rate, 600, false, 46_000_000L) == rate;
            assert pace.scheduled == rate && pace.paused();
            for (int t = 0; t < delay; t++) assert pace.advance(rate, 600, false, 1) == rate;
            assert pace.advance(rate, 600, false, 1) == 2 * rate;
            pace.reset(2 * rate);
            assert pace.advance(2 * rate, 600, false, 1) == 2 * rate;
            assert new ConstructionPace(mode, 600, 256).advance(0, 600, true, 1) == rate;
        }
        for (String mode : new String[]{"fast","dynamic","cinematic"}) {
            for (boolean undo : new boolean[]{false, true}) {
                int total = 98304, applied = 0;
                var pace = new ConstructionPace(mode, total, 256);
                int[] loads = {15,30,36,27,50,43,5};
                for (int tick = 0; tick < 5000 && applied < total; tick++) {
                    long ms = loads[(tick / 55) % loads.length];
                    int next = pace.advance(applied, total, undo, ms * 1_000_000);
                    assert next >= applied && next <= total;
                    assert next - applied <= (pace.paused() ? 0 : pace.rate / (ms >= 35 ? 4 : ms >= 25 ? 2 : 1));
                    applied = next;
                }
                assert applied == total;
            }
        }
    }
}
