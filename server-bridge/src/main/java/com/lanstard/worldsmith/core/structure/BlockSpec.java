package com.lanstard.worldsmith.core.structure;

import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;

public record BlockSpec(String id, Map<String, String> properties) {
    private static final Pattern ID = Pattern.compile("[a-z0-9_.-]+:[a-z0-9/._-]+");
    private static final Pattern PROPERTY = Pattern.compile("[a-z0-9_.-]+");
    public static final String AIR = "minecraft:air";
    public static final String VOID = "minecraft:structure_void";

    public BlockSpec {
        id = resourceId(id);
        properties.forEach((key, value) -> {
            if (!PROPERTY.matcher(key).matches() || !PROPERTY.matcher(value).matches()) {
                throw new IllegalArgumentException("Invalid block property: " + key + "=" + value);
            }
        });
        properties = Map.copyOf(properties);
    }

    public static String resourceId(String name) {
        String id = name.contains(":") ? name : "minecraft:" + name;
        if (!ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Invalid resource ID: " + name);
        }
        return id;
    }

    public static BlockSpec parse(String raw) {
        String spec = raw.trim();
        int bracket = spec.indexOf('[');
        if (bracket < 0) {
            return new BlockSpec(spec, Map.of());
        }
        if (!spec.endsWith("]")) {
            throw new IllegalArgumentException("Invalid block state: " + raw);
        }
        return new BlockSpec(spec.substring(0, bracket).trim(),
                parseProperties(spec.substring(bracket + 1, spec.length() - 1)));
    }

    public static Map<String, String> parseProperties(String raw) {
        Map<String, String> properties = new TreeMap<>();
        if (!raw.isBlank()) {
            for (String pair : raw.split(",", -1)) {
                String[] parts = pair.trim().split("=", -1);
                if (parts.length != 2 || !PROPERTY.matcher(parts[0].trim()).matches()
                        || !PROPERTY.matcher(parts[1].trim()).matches()
                        || properties.put(parts[0].trim(), parts[1].trim()) != null) {
                    throw new IllegalArgumentException("Invalid block property: " + pair);
                }
            }
        }
        return properties;
    }

    public static String format(String id, Map<String, String> properties) {
        if (properties.isEmpty()) { return id; }
        StringBuilder out = new StringBuilder(id).append('[');
        new TreeMap<>(properties).forEach((key, value) -> out.append(key).append('=').append(value).append(','));
        return out.replace(out.length() - 1, out.length(), "]").toString();
    }

    public static String idOf(String spec) {
        int bracket = spec.indexOf('[');
        return bracket < 0 ? spec : spec.substring(0, bracket);
    }

    public static boolean isAir(String canonicalSpec) {
        return switch (idOf(canonicalSpec)) {
            case AIR, "minecraft:cave_air", "minecraft:void_air" -> true;
            default -> false;
        };
    }

    @Override
    public String toString() { return format(id, properties); }
}
