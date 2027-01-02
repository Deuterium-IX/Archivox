package cc.deuterium.archivox;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/** Per-world, per-player restrictions layered on top of the bridge's placement allowlist. */
record MaterialPolicy(String revision, Set<String> disabledMods, Set<String> disabledBlocks) {
    private static final Gson JSON = new Gson();
    private static final int MAX_BYTES = 4 * 1024 * 1024;
    private static final Pattern NAMESPACE = Pattern.compile("[a-z0-9_.-]+");
    private static final Pattern BLOCK = Pattern.compile("[a-z0-9_.-]+:[a-z0-9_./-]+");
    private static final Pattern CAMO = Pattern.compile("[\\[, ]camo=([a-z0-9_./-]+)(?=[,\\]])");

    MaterialPolicy {
        if (!"0".equals(revision) && !UUID.fromString(revision).toString().equals(revision)) {
            throw new IllegalArgumentException("Invalid material revision");
        }
        disabledMods = Set.copyOf(disabledMods);
        disabledBlocks = Set.copyOf(disabledBlocks);
        for (var id : disabledMods) validate(id, true);
        for (var id : disabledBlocks) validate(id, false);
    }

    private static void validate(String id, boolean mod) {
        if (!(mod ? NAMESPACE : BLOCK).matcher(id).matches() || id.contains("..") || id.equals(".")
                || id.equals("minecraft:air")) throw new IllegalArgumentException("Invalid material id");
    }

    private static Path file(Path world, UUID actor) throws IOException {
        Path dir = world.resolve("archivox-materials");
        if (Files.isSymbolicLink(dir)) throw new IOException("Invalid material directory");
        return dir.resolve(actor.toString() + ".json");
    }

    static MaterialPolicy read(Path world, UUID actor) throws IOException {
        Path path = file(world, actor);
        if (Files.notExists(path, LinkOption.NOFOLLOW_LINKS)) return new MaterialPolicy("0", Set.of(), Set.of());
        if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) || Files.size(path) > MAX_BYTES) {
            throw new IOException("Invalid material policy file");
        }
        try {
            var result = JSON.fromJson(Files.readString(path), MaterialPolicy.class);
            if (result == null) throw new IOException("Empty material policy");
            return result;
        } catch (RuntimeException ex) {
            throw new IOException("Invalid material policy", ex);
        }
    }

    static synchronized MaterialPolicy update(Path world, UUID actor, JsonObject body) throws IOException {
        MaterialPolicy old = read(world, actor);
        if (body.size() == 0) return old;
        boolean mod = body.has("mod");
        String key = mod ? "mod" : "block";
        if (!body.keySet().equals(Set.of("revision", key, "enabled"))
                || !body.get("enabled").isJsonPrimitive() || !body.getAsJsonPrimitive("enabled").isBoolean()
                || !body.get(key).isJsonPrimitive() || !body.getAsJsonPrimitive(key).isString()
                || !body.get("revision").isJsonPrimitive() || !body.getAsJsonPrimitive("revision").isString()) {
            throw new IllegalArgumentException("Invalid material preference");
        }
        if (!old.revision.equals(body.get("revision").getAsString())) {
            throw new IllegalArgumentException("Material revision conflict");
        }
        String id = body.get(key).getAsString();
        validate(id, mod);
        var disabled = new HashSet<>(mod ? old.disabledMods : old.disabledBlocks);
        boolean changed = body.get("enabled").getAsBoolean() ? disabled.remove(id) : disabled.add(id);
        if (!changed) return old;
        var next = new MaterialPolicy(UUID.randomUUID().toString(),
                mod ? disabled : old.disabledMods, mod ? old.disabledBlocks : disabled);
        byte[] bytes = JSON.toJson(next).getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) throw new IllegalArgumentException("Material preferences too large");
        Path path = file(world, actor);
        Files.createDirectories(path.getParent());
        Path temp = Files.createTempFile(path.getParent(), "materials-", ".tmp");
        try {
            Files.write(temp, bytes);
            Files.move(temp, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
        return next;
    }

    Map<String,Object> describe() { return describe(Edit.supportedMaterials()); }

    Map<String,Object> describe(List<String> supported) {
        return Map.of("revision", revision, "disabledMods", disabledMods.stream().sorted().toList(),
                "disabledBlocks", disabledBlocks.stream().sorted().toList(), "supported", supported);
    }

    void check(String state) {
        int bracket = state.indexOf('[');
        checkId(bracket < 0 ? state : state.substring(0, bracket));
        if (bracket >= 0 && state.contains("camo=")) {
            var camo = CAMO.matcher(state);
            while (camo.find()) checkId("minecraft:" + camo.group(1));
        }
    }

    private void checkId(String id) {
        if (id.indexOf(':') < 0) id = "minecraft:" + id;
        if (id.equals("minecraft:air")) return;
        if (disabledMods.contains(id.substring(0, id.indexOf(':'))) || disabledBlocks.contains(id)) {
            throw new IllegalArgumentException("Material disabled: " + id);
        }
    }
}
