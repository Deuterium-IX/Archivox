package com.lanstard.worldsmith.core.world;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import static com.lanstard.worldsmith.core.io.JsonInput.*;

public final class Grid {
    private Grid() {}

    public record Pos(int x, int y, int z) {
        public Pos offset(int dx, int dy, int dz) {
            try {
                return new Pos(Math.addExact(x, dx), Math.addExact(y, dy), Math.addExact(z, dz));
            } catch (ArithmeticException e) {
                throw new IllegalArgumentException("Coordinates overflow", e);
            }
        }
    }

    public record Bounds(Pos min, Pos max) {
        public static Bounds between(Pos a, Pos b) {
            return new Bounds(new Pos(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
                    new Pos(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)));
        }

        public int sx() { return max.x - min.x + 1; }
        public int sy() { return max.y - min.y + 1; }
        public int sz() { return max.z - min.z + 1; }
        public long volume() { return (long) sx() * sy() * sz(); }

        public boolean contains(int x, int y, int z) {
            return x >= min.x && x <= max.x && y >= min.y && y <= max.y && z >= min.z && z <= max.z;
        }

        public void writeJson(JsonObject out) {
            out.add("min", xyz(min));
            out.add("max", xyz(max));
            out.add("size", xyz(sx(), sy(), sz()));
        }
    }

    public static Pos pos(JsonElement input, String name) {
        var values = array(input, name, 3);
        return new Pos(integer(values.get(0), name), integer(values.get(1), name), integer(values.get(2), name));
    }

    public static Vec vector(JsonElement input, String name) {
        var values = array(input, name, 3);
        return new Vec(number(values.get(0), name), number(values.get(1), name), number(values.get(2), name));
    }

    public static JsonArray xyz(Pos point) {
        return xyz(point.x, point.y, point.z);
    }

    public static JsonArray xyz(int x, int y, int z) {
        JsonArray out = new JsonArray(3);
        out.add(x);
        out.add(y);
        out.add(z);
        return out;
    }

    public static Bounds optionalBounds(JsonObject request) {
        JsonElement nested = value(request, "bounds", "region");
        JsonObject spec = nested == null ? request : object(nested, "bounds");
        JsonElement min = value(spec, "min"), max = value(spec, "max");
        if (min != null || max != null) {
            return Bounds.between(pos(min, "min"), pos(max, "max"));
        }
        JsonElement origin = value(spec, "origin"), size = value(spec, "size");
        if (origin == null && size == null) {
            return null;
        }
        Pos base = pos(origin, "origin"), dimensions = pos(size, "size");
        if (dimensions.x < 1 || dimensions.y < 1 || dimensions.z < 1) {
            throw new IllegalArgumentException("All size entries must be positive");
        }
        return new Bounds(base, base.offset(dimensions.x - 1, dimensions.y - 1, dimensions.z - 1));
    }

    public static long chunkKey(int cx, int cz) {
        return (cx & 0xffffffffL) | ((long) cz << 32);
    }

    public static int chunkX(long key) { return (int) key; }
    public static int chunkZ(long key) { return (int) (key >> 32); }

    public static final class Vec {
        public final double x, y, z;

        public Vec(double x, double y, double z) {
            this.x = x;
            this.y = y;
            this.z = z;
        }

        public Vec add(Vec other) { return add(other.x, other.y, other.z); }
        public Vec add(double dx, double dy, double dz) { return new Vec(x + dx, y + dy, z + dz); }
        public Vec subtract(Vec other) { return add(-other.x, -other.y, -other.z); }
        public Vec scale(double scale) { return new Vec(x * scale, y * scale, z * scale); }
        public Vec cross(Vec other) {
            return new Vec(y * other.z - z * other.y, z * other.x - x * other.z, x * other.y - y * other.x);
        }
        public double lengthSqr() { return x * x + y * y + z * z; }
        public double distanceTo(Vec other) { return Math.sqrt(subtract(other).lengthSqr()); }
        public Vec normalize() {
            double length = Math.sqrt(lengthSqr());
            return length < 1.0E-4 ? new Vec(0, 0, 0) : new Vec(x / length, y / length, z / length);
        }
    }
}
