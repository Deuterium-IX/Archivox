package cc.deuterium.archivox;

import java.util.Arrays;

/** One cursor for preview, one for due writes. No per-block flight state on the server. */
final class ConstructionPace {
    final int duration, rate, stride;
    private final int[] due;
    private int index, ready, divisor = 1;
    int from, scheduled, heldTicks, limitedTicks;

    ConstructionPace(String mode, int total, int limit) {
        int base = switch (mode) {
            case "fast" -> limit;
            case "dynamic" -> 12;
            case "cinematic" -> 4;
            default -> throw new IllegalArgumentException("Expected fast, dynamic or cinematic animation");
        };
        rate = Math.min(limit, Math.max(base, (total + 799) / 800));
        duration = mode.equals("fast") ? 0 : mode.equals("dynamic") ? 8 : 16;
        stride = Math.max(1, (rate * duration + 127) / 128);
        due = new int[duration];
    }

    boolean paused() { return divisor == 0; }

    int advance(int applied, int total, boolean undo, long averageNanos) {
        // Use a lower resume threshold so two neighboring samples cannot toggle the pause.
        divisor = averageNanos >= 45_000_000L || (paused() && averageNanos >= 40_000_000L) ? 0
                : averageNanos >= 35_000_000L ? 4 : averageNanos >= 25_000_000L ? 2 : 1;
        if (paused()) {
            heldTicks++;
            reset(applied);
            return applied;
        }
        if (divisor != 1) limitedTicks++;
        int budget = Math.max(1, rate / divisor);
        if (undo || duration == 0) return Math.min(total, applied + budget);
        ready = due[index];
        from = scheduled;
        // Do not run previews ahead of the real queue when the server slows down.
        scheduled = Math.min(total, Math.max(from, Math.min(from + budget, applied + budget * (duration + 1))));
        due[index] = scheduled;
        index = (index + 1) % duration;
        return Math.min(ready, applied + budget);
    }

    void reset(int applied) {
        Arrays.fill(due, applied);
        from = scheduled = ready = applied;
        index = 0;
    }

    String status() {
        return switch (divisor) {
            case 0 -> "，服务器负载过高，等待恢复";
            case 4 -> "，服务器限速至 25%";
            case 2 -> "，服务器限速至 50%";
            default -> "";
        };
    }
}
