package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import net.minecraft.commands.Commands;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.storage.LevelResource;
import net.neoforged.bus.api.EventPriority;
import net.neoforged.fml.ModList;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.entity.player.PlayerInteractEvent;

/** Player-scoped, read-only access. No command or HTTP route here authorizes an edit. */
final class MapAccess {
    static final Set<String> ROUTES = Set.of("/map/pair", "/map/live", "/map/scan", "/map/list", "/map/save",
            "/map/edit", "/map/delete", "/map/refresh", "/map/lock", "/map/renew", "/map/unlock", "/map/materials");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final long TTL = Duration.ofDays(7).toMillis();
    private record Code(String text, long issued) {}
    private record Wand(String dimension, BlockPos first, BlockPos second) {}
    private final Map<UUID, Code> codes = new HashMap<>();
    private final Map<UUID, Wand> wands = new HashMap<>();

    // The HTTP worker runs only the captured filesystem operation, never accesses a player or world.
    interface Storage {
        Object run() throws IOException;
    }

    void register() {
        NeoForge.EVENT_BUS.addListener(this::commands);
        NeoForge.EVENT_BUS.addListener(this::logout);
        NeoForge.EVENT_BUS.addListener(EventPriority.HIGHEST, this::left);
        NeoForge.EVENT_BUS.addListener(EventPriority.HIGHEST, this::right);
    }

    private void commands(RegisterCommandsEvent event) {
        var root = Commands.literal("axmap").requires(s -> s.getPlayer() != null);
        for (String action : List.of("pair", "revoke", "wand")) {
            root.then(Commands.literal(action).executes(ctx -> {
                ServerPlayer player = ctx.getSource().getPlayerOrException();
                UUID uuid = player.getUUID();
                if (action.equals("pair")) {
                    String code;
                    do { code = random(6); } while (find(code) != null);
                    codes.put(uuid, new Code(code, System.nanoTime()));
                    var copy = new ClickEvent(ClickEvent.Action.COPY_TO_CLIPBOARD, code);
                    player.sendSystemMessage(Component.literal("[Archivox] 本人配对码 " + code + "（点击复制，120 秒内有效，请勿分享）")
                            .withStyle(style -> style.withClickEvent(copy)));
                } else if (action.equals("wand")) {
                    boolean enabled = wands.remove(uuid) == null;
                    if (enabled) wands.put(uuid, new Wand(dimension(player), null, null));
                    player.sendSystemMessage(Component.literal(enabled
                            ? "[Archivox] 选区已开启。主手持木斧，左键选第一点，右键选第二点。再次 /axmap wand 关闭。"
                            : "[Archivox] 选区已关闭，恢复读取 WorldEdit。"));
                } else {
                    codes.remove(uuid);
                    try {
                        Files.deleteIfExists(sessionPath(ctx.getSource().getServer(), uuid));
                        RegionLocks.release(uuid);
                        player.sendSystemMessage(Component.literal("[Archivox] 已撤销配对。"));
                    } catch (IOException ex) {
                        player.sendSystemMessage(Component.literal("[Archivox] 撤销失败，请联系管理员。"));
                        return 0;
                    }
                }
                return 1;
            }));
        }
        event.getDispatcher().register(root);
    }

    private void logout(PlayerEvent.PlayerLoggedOutEvent event) {
        UUID id = event.getEntity().getUUID();
        codes.remove(id);
        wands.remove(id);
    }

    private static String dimension(ServerPlayer p) {
        return p.level().dimension().location().toString();
    }

    private void left(PlayerInteractEvent.LeftClickBlock e) {
        if (e.getAction() == PlayerInteractEvent.LeftClickBlock.Action.START && select(e, true)) e.setCanceled(true);
    }

    private void right(PlayerInteractEvent.RightClickBlock e) {
        if (select(e, false)) {
            e.setCancellationResult(InteractionResult.SUCCESS);
            e.setCanceled(true);
        }
    }

    private boolean select(PlayerInteractEvent e, boolean first) {
        if (!(e.getEntity() instanceof ServerPlayer p) || e.getHand() != InteractionHand.MAIN_HAND
                || !p.getMainHandItem().is(Items.WOODEN_AXE)) return false;
        Wand wand = wands.get(p.getUUID());
        if (wand == null) return false;
        BlockPos pos = e.getPos().immutable();
        if (!p.canInteractWithBlock(pos, 0) || !p.level().hasChunkAt(pos) || p.level().isEmptyBlock(pos)) return true;
        String dim = dimension(p);
        if (!dim.equals(wand.dimension())) wand = new Wand(dim, null, null);
        wands.put(p.getUUID(), new Wand(dim, first ? pos : wand.first(), first ? wand.second() : pos));
        p.sendSystemMessage(Component.literal("[Archivox] " + (first ? "第一点 " : "第二点 ") + pos.toShortString()));
        return true;
    }

    private Map<String, Object> current(ServerPlayer p) {
        Wand wand = wands.get(p.getUUID());
        if (wand == null) return Players.selection(p);
        BlockPos a = wand.first(), b = wand.second();
        if (!dimension(p).equals(wand.dimension()) || a == null || b == null) {
            throw new IllegalArgumentException("请在当前维度用木斧左、右键选取两个位置。");
        }
        return Map.of("dimension", wand.dimension(),
                "min", new int[]{Math.min(a.getX(), b.getX()), Math.min(a.getY(), b.getY()), Math.min(a.getZ(), b.getZ())},
                "max", new int[]{Math.max(a.getX(), b.getX()), Math.max(a.getY(), b.getY()), Math.max(a.getZ(), b.getZ())});
    }

    private static String random(int bytes) {
        byte[] data = new byte[bytes];
        RANDOM.nextBytes(data);
        return HexFormat.of().formatHex(data);
    }

    private UUID find(String text) {
        for (var entry : codes.entrySet()) {
            Code code = entry.getValue();
            if (System.nanoTime() - code.issued() < Duration.ofSeconds(120).toNanos()
                    && code.text().equals(text)) return entry.getKey();
        }
        return null;
    }

    private static Path sessionPath(MinecraftServer server, UUID id) {
        return server.getWorldPath(LevelResource.ROOT).resolve("archivox-sessions").resolve(id + ".session");
    }

    private static byte[] digest(String token) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static SecurityException invalid() {
        return new SecurityException("请在游戏中使用 /axmap pair 重新配对。");
    }

    private Object pair(MinecraftServer server, JsonObject request) {
        fields(request, "code", "player");
        UUID uuid = find(string(request, "code").trim().toLowerCase(Locale.ROOT));
        if (uuid == null) throw invalid();
        ServerPlayer player = server.getPlayerList().getPlayer(uuid);
        if (player == null || request.has("player")
                && !player.getGameProfile().getName().equalsIgnoreCase(string(request, "player"))) throw invalid();
        codes.remove(uuid);
        String token = uuid + "." + random(32);
        Path file = sessionPath(server, uuid);
        try {
            Files.createDirectories(file.getParent());
            Files.writeString(file, (System.currentTimeMillis() + TTL) + " " + HexFormat.of().formatHex(digest(token)));
        } catch (IOException ex) {
            throw new IllegalStateException("Cannot save pairing");
        }
        RegionLocks.release(uuid);
        return Map.of("token", token, "player", player.getGameProfile().getName(), "uuid", uuid.toString());
    }

    static UUID authenticate(MinecraftServer server, String auth) {
        if (auth == null || !auth.matches("Bearer [0-9a-f-]{36}\\.[0-9a-f]{64}")) throw invalid();
        try {
            String token = auth.substring(7);
            UUID uuid = UUID.fromString(token.substring(0, 36));
            String[] stored = Files.readString(sessionPath(server, uuid)).split(" ", 2);
            if (stored.length != 2 || Long.parseLong(stored[0]) <= System.currentTimeMillis()
                    || !MessageDigest.isEqual(digest(token), HexFormat.of().parseHex(stored[1]))) throw invalid();
            return uuid;
        } catch (IOException | IllegalArgumentException ex) {
            throw invalid();
        }
    }

    private static void fields(JsonObject request, String... allowed) {
        if (!Set.of(allowed).containsAll(request.keySet())) throw new IllegalArgumentException("Unexpected map field");
    }

    private static String string(JsonObject request, String key) {
        if (!request.has(key) || !request.get(key).isJsonPrimitive() || !request.getAsJsonPrimitive(key).isString()) {
            throw new IllegalArgumentException("Expected string: " + key);
        }
        return request.get(key).getAsString();
    }

    private static Map<String, Object> record(SharedSelections.Actor actor, Map<String, Object> saved) {
        var data = new HashMap<>(saved);
        data.remove("dataId");
        RegionLocks.describe(actor.id(), data);
        data.put("canManage", actor.canManage(saved));
        data.put("player", data.remove("ownerName"));
        data.put("uuid", data.remove("ownerUuid"));
        return data;
    }

    final class Request {
        private final String path;
        private final JsonObject body;
        private final String auth;
        private JsonObject start;
        private Region.Scan scan;
        private Map<String,Object> original;

        Request(String path, JsonObject body, String auth) {
            this.path = path;
            this.body = body;
            this.auth = auth;
        }

        Object advance(MinecraftServer server) {
            if (path.equals("/map/pair")) return pair(server, body);
            UUID uuid = authenticate(server, auth);
            ServerPlayer player = server.getPlayerList().getPlayer(uuid);
            var actor = new SharedSelections.Actor(uuid,
                    player != null && server.getPlayerList().isOp(player.getGameProfile()));
            Path world = server.getWorldPath(LevelResource.ROOT);
            if (path.equals("/map/materials")) {
                if (!body.isEmpty()) {
                    boolean mod = body.has("mod");
                    String key = mod ? "mod" : "block";
                    fields(body, "revision", key, "enabled");
                    String id = string(body, key);
                    string(body, "revision");
                    if (!body.has("enabled") || !body.get("enabled").isJsonPrimitive()
                            || !body.getAsJsonPrimitive("enabled").isBoolean()) {
                        throw new IllegalArgumentException("Expected enabled boolean");
                    }
                    if (mod) {
                        if (!ModList.get().isLoaded(id) && BuiltInRegistries.BLOCK.keySet().stream()
                                .noneMatch(k -> k.getNamespace().equals(id))) {
                            throw new IllegalArgumentException("Unknown material namespace");
                        }
                    } else {
                        var block = ResourceLocation.tryParse(id);
                        if (block == null || !block.toString().equals(id) || !BuiltInRegistries.BLOCK.containsKey(block)) {
                            throw new IllegalArgumentException("Unknown material block");
                        }
                    }
                }
                var supported = Edit.supportedMaterials();
                return (Storage) () -> MaterialPolicy.update(world, uuid, body).describe(supported);
            }
            if (path.equals("/map/renew") || path.equals("/map/unlock")) {
                fields(body, "leaseId");
                return RegionLocks.manage(uuid, string(body, "leaseId"), path.equals("/map/renew"));
            }
            if (path.equals("/map/lock")) {
                fields(body, "id", "version");
                String holder = player != null ? player.getGameProfile().getName()
                        : server.getProfileCache() == null ? uuid.toString()
                        : server.getProfileCache().get(uuid).map(profile -> profile.getName()).orElse(uuid.toString());
                try {
                    var row = SharedSelections.refreshSource(world, body);
                    return RegionLocks.lock(uuid, holder, row);
                } catch (IOException ex) {
                    throw new IllegalStateException("Map storage unavailable");
                }
            }
            if (path.equals("/map/list")) {
                fields(body);
                return (Storage) () -> Map.of("items", SharedSelections.list(world).stream().map(row -> record(actor, row)).toList());
            }
            boolean save = path.equals("/map/save");
            boolean edit = path.equals("/map/edit");
            boolean refresh = path.equals("/map/refresh");
            if (path.equals("/map/delete")) {
                fields(body, "id", "version");
                return (Storage) () -> {
                    RegionLocks.requireWritable(uuid, SharedSelections.manageable(world, actor, body), true);
                    return SharedSelections.delete(world, actor, body);
                };
            }
            if (edit) {
                fields(body, "id", "version", "name", "path", "replace");
                if (!body.has("replace") || !body.get("replace").isJsonPrimitive()
                        || !body.getAsJsonPrimitive("replace").isBoolean()) {
                    throw new IllegalArgumentException("Expected replace boolean");
                }
                if (!body.get("replace").getAsBoolean()) {
                    return (Storage) () -> {
                        RegionLocks.requireWritable(uuid, SharedSelections.manageable(world, actor, body), false);
                        return record(actor, SharedSelections.rename(world, actor, body));
                    };
                }
            } else if (refresh) fields(body, "id", "version");
            else if (save) fields(body, "name", "path", "min", "max", "dimension");
            else fields(body, "id");
            if (edit || refresh) {
                // Recheck the version on publication. Operator status is sampled again on the final scan tick.
                if (original == null) {
                    try {
                        original = refresh ? SharedSelections.refreshSource(world, body)
                                : SharedSelections.manageable(world, actor, body);
                        RegionLocks.requireWritable(uuid, original, edit);
                    } catch (IOException ex) {
                        throw new IllegalStateException("Map storage unavailable");
                    }
                }
            } else if (body.has("id")) {
                String id = string(body, "id");
                return (Storage) () -> record(actor, path.equals("/map/scan")
                        ? SharedSelections.snapshot(world, id) : SharedSelections.get(world, id));
            }
            if (!refresh && player == null) throw new IllegalArgumentException("本人不在线，请先加入游戏。");
            String name = refresh ? (String) original.get("ownerName") : player.getGameProfile().getName();
            Map<String, Object> area = refresh ? original : current(player);
            JsonObject box = ArchivoxBridge.JSON.toJsonTree(area).getAsJsonObject();
            if (path.equals("/map/live")) {
                var result = new HashMap<>(area);
                RegionLocks.describe(uuid, result);
                result.put("player", name);
                result.put("uuid", uuid.toString());
                return result;
            }
            if (scan == null) {
                if (save) {
                    for (String key : List.of("dimension", "min", "max")) {
                        if (!box.get(key).toString().equals(String.valueOf(body.get(key)))) {
                            throw new IllegalArgumentException("选区已变化，请刷新后重新保存。");
                        }
                    }
                }
                if (save || edit) RegionLocks.requireWritable(uuid, area, false);
                start = box;
                scan = new Region.Scan(Region.parse(server, box), false);
            } else if (!start.equals(box)) {
                throw new IllegalArgumentException("扫描期间选区已变化，请重试。");
            }
            Object result = scan.advance();
            if (result == null) return null;
            List<?> blocks = (List<?>) ((Map<?, ?>) result).get("blocks");
            if (refresh) return (Storage) () -> record(actor, SharedSelections.refresh(world, body, blocks));
            if (save || edit) return (Storage) () -> record(actor, SharedSelections.save(world, actor, name, body, area, blocks));
            var data = new HashMap<>(area);
            RegionLocks.describe(uuid, data);
            data.put("blocks", blocks);
            data.put("player", name);
            data.put("uuid", uuid.toString());
            return data;
        }
    }
}
