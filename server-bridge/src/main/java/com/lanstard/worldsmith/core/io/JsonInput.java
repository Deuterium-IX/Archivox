package com.lanstard.worldsmith.core.io;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

public final class JsonInput {
    public static final int EDIT_VOLUME = 262_144;
    public static final int MAX_UNDO_VOLUME = 4_000_000;
    public static final int MAX_STREAM_VOLUME = 8_000_000;
    public static final int MAX_MACRO_EDGE = 2048;
    public static final int MAX_MAP_EDGE = 4096;

    private JsonInput() {}

    public static JsonObject ok() {
        JsonObject out = new JsonObject();
        out.addProperty("ok", true);
        return out;
    }

    public static JsonElement value(JsonObject json, String... keys) {
        for (String key : keys) {
            JsonElement value = json.get(key);
            if (value != null && !value.isJsonNull()) {
                return value;
            }
        }
        return null;
    }

    public static String string(JsonObject json, String key, String fallback) {
        JsonElement value = value(json, key);
        return value == null ? fallback : string(value, key);
    }

    public static String string(JsonElement value, String name) {
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()) {
            throw new IllegalArgumentException(name + " must be a string");
        }
        return value.getAsString();
    }

    public static int integer(JsonObject json, String key, int fallback) {
        JsonElement value = value(json, key);
        return value == null ? fallback : integer(value, key);
    }

    public static int integer(JsonElement value, String name) {
        long result = whole(value, name);
        if (result < Integer.MIN_VALUE || result > Integer.MAX_VALUE) {
            throw new IllegalArgumentException(name + " is outside the integer range");
        }
        return (int) result;
    }

    public static long whole(JsonElement value, String name) {
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber()) {
            throw new IllegalArgumentException(name + " must be an integer");
        }
        try {
            return value.getAsBigDecimal().longValueExact();
        } catch (ArithmeticException | NumberFormatException e) {
            throw new IllegalArgumentException(name + " must be an integer", e);
        }
    }

    public static long seed(JsonObject json, long fallback) {
        JsonElement value = value(json, "seed");
        return value == null ? fallback : whole(value, "seed");
    }

    public static int integer(JsonObject json, String key, int fallback, int min, int max) {
        int result = integer(json, key, fallback);
        if (result < min || result > max) {
            throw new IllegalArgumentException(key + " must be in [" + min + ", " + max + "]");
        }
        return result;
    }

    public static double number(JsonObject json, String key, double fallback, double min, double max) {
        JsonElement value = value(json, key);
        double result = value == null ? fallback : number(value, key);
        if (result < min || result > max) {
            throw new IllegalArgumentException(key + " must be in [" + min + ", " + max + "]");
        }
        return result;
    }

    public static double number(JsonElement value, String name) {
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber() || !Double.isFinite(value.getAsDouble())) {
            throw new IllegalArgumentException(name + " must be a finite number");
        }
        return value.getAsDouble();
    }

    public static boolean bool(JsonObject json, String key, boolean fallback) {
        JsonElement value = value(json, key);
        if (value == null) {
            return fallback;
        }
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isBoolean()) {
            throw new IllegalArgumentException(key + " must be a boolean");
        }
        return value.getAsBoolean();
    }

    public static JsonObject object(JsonElement value, String name) {
        if (value == null || !value.isJsonObject()) {
            throw new IllegalArgumentException(name + " must be an object");
        }
        return value.getAsJsonObject();
    }

    public static JsonArray array(JsonElement value, String name) {
        if (value == null || !value.isJsonArray()) {
            throw new IllegalArgumentException(name + " must be an array");
        }
        return value.getAsJsonArray();
    }

    public static JsonArray array(JsonElement value, String name, int length) {
        JsonArray result = array(value, name);
        if (result.size() != length) {
            throw new IllegalArgumentException(name + " must have " + length + " entries");
        }
        return result;
    }

}
