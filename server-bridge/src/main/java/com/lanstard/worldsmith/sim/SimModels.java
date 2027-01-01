package com.lanstard.worldsmith.sim;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static com.lanstard.worldsmith.sim.SimAssetCatalog.*;

final class SimModels {
    static final List<String> HORIZONTAL = List.of("north", "south", "east", "west");
    static final float FLUID_HEIGHT = 0.88f;
    static final List<Box> FLUID_SURFACE = List.of(new Box(0, 0, 0, 1, FLUID_HEIGHT, 1, null));

    private SimModels() {}

    static List<Box> boxes(String id, String shape, Map<String, String> props) {
        String facing = props.getOrDefault("facing", "north");
        return switch (shape) {
            case "cross", "plant" -> List.of();
            case "slab" -> switch (props.getOrDefault("type", "bottom")) {
                case "top" -> List.of(box(0, 8, 0, 16, 16, 16));
                case "double" -> FULL;
                default -> List.of(box(0, 0, 0, 16, 8, 16));
            };
            case "stairs" -> stairs(props, facing);
            case "fence", "wall", "pane" -> connections(shape, props);
            case "fence_gate" -> gate(props, facing);
            case "carpet" -> List.of(box(0, 0, 0, 16, 1, 16));
            case "torch" -> id.contains("wall_torch")
                    ? List.of(rotate(box(6.4f, 3, 11, 9.6f, 13, 16), facing))
                    : List.of(box(6.4f, 0, 6.4f, 9.6f, 10, 9.6f));
            case "lantern" -> lantern(props);
            case "door" -> List.of(rotate(box(0, 0, 13, 16, 16, 16), gateFacing(props, facing)));
            case "trapdoor" -> List.of("true".equals(props.get("open")) ? rotate(box(0, 0, 13, 16, 16, 16), facing)
                    : "top".equals(props.get("half")) ? box(0, 13, 0, 16, 16, 16) : box(0, 0, 0, 16, 3, 16));
            default -> id.equals("minecraft:water") || id.equals("minecraft:lava") ? FLUID_SURFACE : FULL;
        };
    }

    static boolean isConnected(String shape) {
        return shape.equals("pane") || shape.equals("fence") || shape.equals("wall");
    }

    private static List<Box> stairs(Map<String, String> props, String facing) {
        boolean top = "top".equals(props.get("half"));
        int baseBottom = top ? 8 : 0, baseTop = top ? 16 : 8;
        int stepBottom = top ? 0 : 8, stepTop = top ? 8 : 16;
        String shape = props.getOrDefault("shape", "straight");
        List<Box> parts = new ArrayList<>();
        parts.add(box(0, baseBottom, 0, 16, baseTop, 16));
        if (shape.startsWith("outer_")) {
            int left = shape.endsWith("left") ? 0 : 8;
            parts.add(rotate(box(left, stepBottom, 0, left + 8, stepTop, 8), facing));
        } else {
            parts.add(rotate(box(0, stepBottom, 0, 16, stepTop, 8), facing));
            if (shape.startsWith("inner_")) {
                int left = shape.endsWith("left") ? 0 : 8;
                parts.add(rotate(box(left, stepBottom, 8, left + 8, stepTop, 16), facing));
            }
        }
        return List.copyOf(parts);
    }

    static List<Box> connections(String shape, Map<String, String> props) {
        boolean pane = shape.equals("pane"), wall = shape.equals("wall");
        float low = pane ? 7 : wall ? 4 : 6, high = 16 - low;
        List<Box> result = new ArrayList<>();
        if (!wall || !"false".equals(props.get("up"))) {
            result.add(box(low, 0, low, high, 16, high));
        }
        for (String direction : HORIZONTAL) {
            String connection = props.getOrDefault(direction, "none");
            if (connection.equals("none") || connection.equals("false")) { continue; }
            if (pane || wall) {
                float width = wall ? 5 : 7;
                float height = pane || connection.equals("tall") ? 16 : 14;
                result.add(rotate(box(width, 0, 0, 16 - width, height, low), direction));
                if (wall && "false".equals(props.get("up"))) {
                    result.add(rotate(box(width, 0, low, 16 - width, height, 8), direction));
                }
            } else {
                result.add(rotate(box(7, 6, 0, 9, 9, low), direction));
                result.add(rotate(box(7, 12, 0, 9, 15, low), direction));
            }
        }
        return List.copyOf(result);
    }

    private static List<Box> gate(Map<String, String> props, String facing) {
        if ("true".equals(props.get("open"))) {
            return List.of(rotate(box(0, 5, 7, 3, 16, 9), facing), rotate(box(13, 5, 7, 16, 16, 9), facing),
                    rotate(box(0, 6, 1, 2, 14, 7), facing), rotate(box(14, 6, 1, 16, 14, 7), facing));
        }
        return List.of(rotate(box(0, 6, 7, 16, 9, 9), facing), rotate(box(0, 12, 7, 16, 15, 9), facing));
    }

    private static String gateFacing(Map<String, String> props, String facing) {
        if (!"true".equals(props.get("open"))) { return facing; }
        boolean right = "right".equals(props.get("hinge"));
        return switch (facing) {
            case "south" -> right ? "west" : "east";
            case "east" -> right ? "south" : "north";
            case "west" -> right ? "north" : "south";
            default -> right ? "east" : "west";
        };
    }

    private static List<Box> lantern(Map<String, String> props) {
        int h = "true".equals(props.get("hanging")) ? 1 : 0;
        return List.of(box(5, h, 5, 11, h + 7, 11), box(6, h + 7, 6, 10, h + 9, 10),
                box(7, h + 9, 7, 9, h + 11, 9));
    }

    static Box box(float x0, float y0, float z0, float x1, float y1, float z1) {
        return new Box(x0 / 16, y0 / 16, z0 / 16, x1 / 16, y1 / 16, z1 / 16, null);
    }

    private static Box rotate(Box b, String facing) {
        return switch (facing) {
            case "south" -> new Box(1 - b.x1(), b.y0(), 1 - b.z1(), 1 - b.x0(), b.y1(), 1 - b.z0(), null);
            case "east" -> new Box(1 - b.z1(), b.y0(), b.x0(), 1 - b.z0(), b.y1(), b.x1(), null);
            case "west" -> new Box(b.z0(), b.y0(), 1 - b.x1(), b.z1(), b.y1(), 1 - b.x0(), null);
            default -> b;
        };
    }
}
