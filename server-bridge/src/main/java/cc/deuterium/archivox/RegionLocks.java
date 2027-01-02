package cc.deuterium.archivox;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import net.minecraft.core.BlockPos;

/** One in-memory, expiring lease per paired Minecraft identity. */
final class RegionLocks {
    private static final long TTL = 120_000L;
    private static final Map<UUID, Lease> leases = new HashMap<>();
    private RegionLocks() {}

    private record Box(String dimension, BlockPos min, BlockPos max) {
        private static BlockPos point(Object p) {
            int[] a = (int[])p;
            return new BlockPos(a[0], a[1], a[2]);
        }

        static Box from(Map<String, ?> area) {
            return new Box((String)area.get("dimension"), point(area.get("min")), point(area.get("max")));
        }

        boolean overlaps(Box b) {
            return dimension.equals(b.dimension)
                    && min.getX() <= b.max.getX() && max.getX() >= b.min.getX()
                    && min.getY() <= b.max.getY() && max.getY() >= b.min.getY()
                    && min.getZ() <= b.max.getZ() && max.getZ() >= b.min.getZ();
        }

        boolean contains(String dim, BlockPos p) {
            return dimension.equals(dim)
                    && min.getX() <= p.getX() && max.getX() >= p.getX()
                    && min.getY() <= p.getY() && max.getY() >= p.getY()
                    && min.getZ() <= p.getZ() && max.getZ() >= p.getZ();
        }
    }

    private record Lease(String id, String actor, String holder, String snapshotId, Box box, long expiresAt) {
        Map<String, Object> view(boolean mine) {
            return mine ? Map.of("holder", holder, "mine", true, "expiresAt", expiresAt, "leaseId", id)
                        : Map.of("holder", holder, "mine", false, "expiresAt", expiresAt);
        }

        IllegalArgumentException conflict() {
            return new IllegalArgumentException("Region locked by " + holder);
        }
    }

    private static void expire(long now) {
        leases.values().removeIf(item -> item.expiresAt <= now);
    }

    static synchronized Map<String,Object> lock(UUID actor, String holder, Map<String,?> area) {
        return acquire(actor, holder, area, System.currentTimeMillis());
    }

    // Server clock only. Explicit time permits deterministic expiry tests.
    static synchronized Map<String,Object> acquire(UUID actor, String holder, Map<String,?> area, long now) {
        expire(now);
        if (!(area.get("id") instanceof String snapshotId) || snapshotId.isBlank()) {
            throw new IllegalArgumentException("Saved snapshot required");
        }
        Box box = Box.from(area);
        Lease old = leases.get(actor);
        if (old != null && (!old.box.equals(box) || !old.snapshotId.equals(snapshotId))) throw old.conflict();
        for (Lease lease : leases.values()) {
            if (lease != old && lease.box.overlaps(box)) throw lease.conflict();
        }
        String id = old == null ? UUID.randomUUID().toString() : old.id;
        Lease lease = new Lease(id, actor.toString(), holder, snapshotId, box, now + TTL);
        leases.put(actor, lease);
        return lease.view(true);
    }

    static synchronized Map<String,Object> manage(UUID actor, String id, boolean renew) {
        long now = System.currentTimeMillis();
        expire(now);
        Lease old = leases.get(actor);
        if (old == null || !old.id.equals(id)) throw new IllegalArgumentException("Lease missing or expired");
        if (!renew) {
            leases.remove(actor);
            return Map.of("ok", true);
        }
        Lease lease = new Lease(id, old.actor, old.holder, old.snapshotId, old.box, now + TTL);
        leases.put(actor, lease);
        return lease.view(true);
    }

    static synchronized void describe(UUID viewer, Map<String,Object> result) {
        expire(System.currentTimeMillis());
        Box box = Box.from(result);
        for (Lease lease : leases.values()) {
            if (!lease.box.overlaps(box)) continue;
            result.put("lock", lease.view(lease.actor.equals(viewer.toString()) && lease.box.equals(box)
                    && lease.snapshotId.equals(result.get("id"))));
            return;
        }
    }

    static synchronized void requireWritable(UUID actor, Map<String,?> area, boolean movingOrDeleting) {
        expire(System.currentTimeMillis());
        Box box = Box.from(area);
        for (Lease lease : leases.values()) {
            if (lease.box.overlaps(box) && (movingOrDeleting || !lease.actor.equals(actor.toString())
                    || !lease.box.equals(box))) throw lease.conflict();
        }
    }

    static synchronized void check(String actorUUID, String dimension, BlockPos pos) {
        if (leases.isEmpty()) return;
        long now = System.currentTimeMillis();
        for (Lease lease : leases.values()) {
            if (lease.expiresAt > now && !lease.actor.equals(actorUUID) && lease.box.contains(dimension, pos))
                throw lease.conflict();
        }
    }

    static synchronized void requireHeld(UUID actor, String dimension, BlockPos pos) {
        Lease lease = leases.get(actor);
        if (lease == null || lease.expiresAt <= System.currentTimeMillis()
                || !lease.box.contains(dimension, pos)) throw new IllegalArgumentException("Region lease required");
    }

    static synchronized void requireHeld(UUID actor, String dimension, BlockPos pos, String snapshotId) {
        requireHeld(actor, dimension, pos);
        if (!leases.get(actor).snapshotId.equals(snapshotId)) {
            throw new IllegalArgumentException("Region lease requires matching snapshot");
        }
    }

    static synchronized void release(UUID actor) { leases.remove(actor); }
    static synchronized void clear() { leases.clear(); }
}
