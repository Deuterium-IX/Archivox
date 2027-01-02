package cc.deuterium.archivox;

import com.google.gson.JsonObject;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.builder.LiteralArgumentBuilder;
import java.time.Duration;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;

/** Only accessed from the server thread. The agent pulls work rather than executing chat as commands. */
final class Wishes {
    private static final String CONSOLE = "console";
    private static final long TIMEOUT = Duration.ofMinutes(10).toNanos();
    private static final String HELP = "/wish [terrain] [auto] [we|selected] <愿望>。terrain 授权地形挖填，auto 自动施工，we 或 selected 木斧选区。/wish preview | build | undo | cancel | status | pause | resume | abort | progress";
    private final Map<String, Task> tasks = new LinkedHashMap<>();
    private final Map<String, Preview> previews = new HashMap<>();
    private final Map<String, String> status = new HashMap<>();
    boolean enabled;

    private record Preview(JsonObject area, String planId, GhostPreview ghost, long created) {}

    private static final class Task {
        final String job = UUID.randomUUID().toString();
        final String owner, action;
        final JsonObject payload;
        final long created = System.nanoTime();
        boolean sent, consumed;

        Task(String owner, String name, String action, String wish, JsonObject area) {
            this.owner = owner;
            this.action = action;
            payload = area.deepCopy();
            payload.addProperty("job", job);
            payload.addProperty("player", owner);
            payload.addProperty("name", name);
            payload.addProperty("action", action);
            payload.addProperty("wish", wish);
        }
    }

    // Only explicit command literals grant excavation or automatic submission.
    private void planning(LiteralArgumentBuilder<CommandSourceStack> root, boolean terrain, boolean auto, boolean we) {
        root.then(Commands.argument("wish", StringArgumentType.greedyString())
                .executes(ctx -> submit(ctx.getSource(), "plan", StringArgumentType.getString(ctx, "wish"), terrain, auto, we)));
        if (!we) {
            for (String alias : new String[]{"we","selected"}) {
                var selection = Commands.literal(alias);
                planning(selection,terrain,auto,true);
                root.then(selection);
            }
        }
        if (!auto && !we) {
            var automatic = Commands.literal("auto");
            planning(automatic,terrain,true,false);
            root.then(automatic);
        }
    }

    void register(RegisterCommandsEvent event) {
        var root = Commands.literal("wish").requires(Wishes::allowed)
                .executes(ctx -> submit(ctx.getSource(), "help", ""));
        planning(root,false,false,false);
        var sculpt = Commands.literal("terrain");
        planning(sculpt,true,false,false);
        root.then(sculpt);
        for (String action : new String[]{"build", "undo", "cancel", "status", "help", "preview"}) {
            root.then(Commands.literal(action).executes(ctx -> submit(ctx.getSource(), action, "")));
        }
        event.getDispatcher().register(root);
    }

    static boolean allowed(CommandSourceStack source) {
        ServerPlayer p = source.getPlayer();
        if (p == null) return source.getEntity() == null && source.hasPermission(4)
                && source.getTextName().equals("Server");
        return source.hasPermission(2) && source.getServer().getPlayerList().isOp(p.getGameProfile())
                && p.createCommandSourceStack().hasPermission(2);
    }

    void logout(PlayerEvent.PlayerLoggedOutEvent e) {
        String key = e.getEntity().getUUID().toString();
        tasks.remove(key);
        clear(key,null);
        status.remove(key);
    }

    private void clear(String key, ServerPlayer viewer) {
        Preview old = previews.remove(key);
        if (old != null) old.ghost.hide(viewer);
    }

    void tick(MinecraftServer server) {
        var it = previews.entrySet().iterator();
        while (it.hasNext()) {
            var entry = it.next();
            String owner = entry.getKey();
            Preview preview = entry.getValue();
            ServerPlayer viewer = owner.equals(CONSOLE) ? null : server.getPlayerList().getPlayer(UUID.fromString(owner));
            try {
                if (System.nanoTime()-preview.created >= TIMEOUT || (!owner.equals(CONSOLE)
                        && (viewer == null || !viewer.isAlive() || !dimension(viewer).equals(preview.area.get("dimension").getAsString())
                        || (server.getTickCount()%20 == 0 && !allowed(viewer.createCommandSourceStack()))))) {
                    preview.ghost.hide(viewer);
                    status.put(owner,"预览已失效，请重新提交愿望。");
                    it.remove();
                } else if (viewer != null) preview.ghost.advance(viewer);
            } catch (RuntimeException ex) {
                it.remove();
                status.put(owner,"预览失败，请重新提交愿望。");
                ArchivoxBridge.LOG.warn("Unable to send preview {}",preview.planId,ex);
                if (viewer != null) preview.ghost.hide(viewer);
            }
        }
    }

    private int submit(CommandSourceStack source, String action, String text) {
        return submit(source,action,text,false,false,false);
    }

    private int submit(CommandSourceStack source, String action, String text, boolean terrain, boolean auto, boolean we) {
        try {
            if (!enabled) throw new IllegalArgumentException("桥接未启用，请检查服务端 ARCHIVOX_TOKEN 和端口。");
            expire();
            ServerPlayer p = source.getPlayer();
            String owner = p == null ? CONSOLE : p.getUUID().toString();
            Task existing = tasks.get(owner);
            if (action.equals("preview")) {
                Preview preview = previews.get(owner);
                if (preview == null) throw new IllegalArgumentException("请先提交愿望并等待方案。");
                if (p == null) source.sendSystemMessage(Component.literal("[Archivox] "+preview.ghost.summary()));
                else if (!dimension(p).equals(preview.area.get("dimension").getAsString())) {
                    throw new IllegalArgumentException("维度已改变，请重新提交愿望。");
                } else source.sendSystemMessage(Component.literal("[Archivox] " +
                        (preview.ghost.toggle(p) ? "已显示预览。" : "已隐藏预览。")));
                return 1;
            }
            if (action.equals("status") || action.equals("help")) {
                String message = action.equals("status") ? status.getOrDefault(owner, HELP) : HELP;
                source.sendSystemMessage(Component.literal("[Archivox] " + message));
                return 1;
            }
            if (existing != null && !(action.equals("cancel") && existing.action.equals("plan"))) {
                throw new IllegalArgumentException("已有任务进行中。请用 /wish status 查看进度。");
            }
            if (tasks.size() >= 32 && existing == null) throw new IllegalArgumentException("队列已满，请稍后重试。");
            String wish = text.strip();
            if (wish.length() > 512) throw new IllegalArgumentException("愿望不能超过 512 字符。");
            JsonObject area;
            if (action.equals("build")) {
                Preview preview = previews.get(owner);
                if (preview == null) throw new IllegalArgumentException("请先提交愿望并等待方案。");
                area = preview.area();
                if (p != null && !dimension(p).equals(area.get("dimension").getAsString())) {
                    throw new IllegalArgumentException("请回到生成方案时的维度。");
                }
            } else {
                area = area(source,we,terrain);
                if (action.equals("plan")) {
                    if (wish.isBlank()) throw new IllegalArgumentException(HELP);
                    area.addProperty("terrain",terrain);
                    area.addProperty("auto",auto);
                    Region.parse(source.getServer(), area);
                }
                if (action.equals("plan") || action.equals("cancel")) clear(owner,p);
            }
            Task task = new Task(owner, p == null ? CONSOLE : p.getGameProfile().getName(), action, wish, area);
            tasks.put(owner, task);
            String notice = action.equals("plan") ? "已提交规划 " + (terrain ? "允许地形挖填 " : "")
                    + (auto ? "将自动施工 " : "等待确认 ") + area : "已提交 " + action;
            status.put(owner, notice);
            source.sendSystemMessage(Component.literal("[Archivox] " + notice));
            return 1;
        } catch (IllegalArgumentException ex) {
            source.sendFailure(Component.literal("[Archivox] " + ex.getMessage()));
            return 0;
        }
    }

    private static String dimension(ServerPlayer p) {
        return p.level().dimension().location().toString();
    }

    private static JsonObject area(CommandSourceStack source, boolean selected, boolean terrain) {
        ServerPlayer p = source.getPlayer();
        if (p == null) {
            if (selected) throw new IllegalArgumentException("WorldEdit 选区需要在线玩家。");
            if ("2".equals(System.getenv("ARCHIVOX_CATHEDRAL"))) {
                return box("minecraft:overworld", new int[]{0,-61,0}, new int[]{95,50,127});
            }
            if ("1".equals(System.getenv("ARCHIVOX_CATHEDRAL"))) {
                return box("minecraft:overworld", new int[]{0,-61,0}, new int[]{79,26,95});
            }
            return box("minecraft:overworld", new int[]{0,terrain ? -64 : -61,0}, new int[]{31,-25,31});
        }
        if (selected) {
            JsonObject input = new JsonObject();
            input.addProperty("player", p.getGameProfile().getName());
            return ArchivoxBridge.JSON.toJsonTree(Players.inspect(source.getServer(), input, true)).getAsJsonObject();
        }
        var pos = p.blockPosition().relative(p.getDirection(), 18);
        return box(dimension(p), new int[]{pos.getX()-16, Math.max(p.level().getMinBuildHeight(), pos.getY()-12), pos.getZ()-16},
                new int[]{pos.getX()+15, Math.min(p.level().getMaxBuildHeight()-1, pos.getY()+35), pos.getZ()+15});
    }

    private static JsonObject box(String dimension, int[] min, int[] max) {
        return ArchivoxBridge.JSON.toJsonTree(Map.of("dimension",dimension,"min",min,"max",max)).getAsJsonObject();
    }

    private void expire() {
        tasks.values().removeIf(t -> {
            if (System.nanoTime() - t.created < TIMEOUT) return false;
            status.put(t.owner, "任务超时，请检查 Agent 及施工日志。");
            return true;
        });
    }

    private boolean online(MinecraftServer server, Task t) {
        if (t.owner.equals(CONSOLE)) return true;
        ServerPlayer p = server.getPlayerList().getPlayer(UUID.fromString(t.owner));
        return p != null && allowed(p.createCommandSourceStack())
                && dimension(p).equals(t.payload.get("dimension").getAsString());
    }

    Object poll(MinecraftServer server) {
        expire();
        var iter = tasks.values().iterator();
        while (iter.hasNext()) {
            Task t = iter.next();
            if (t.sent) continue;
            if (!online(server,t)) {
                status.put(t.owner, "权限或维度有变，任务已失效。");
                iter.remove();
                continue;
            }
            t.sent = true;
            return t.payload;
        }
        return Map.of();
    }

    private Task current(MinecraftServer server, JsonObject req) {
        expire();
        String id = req.get("job").getAsString();
        for (Task t : tasks.values()) {
            if (t.sent && t.job.equals(id)) {
                if (online(server,t)) return t;
                tasks.remove(t.owner);
                status.put(t.owner, "权限或维度有变，任务已失效。");
                break;
            }
        }
        throw new IllegalArgumentException("Unknown, cancelled or expired wish job");
    }

    Object reply(MinecraftServer server, JsonObject req) {
        Task t = current(server,req);
        String message = req.get("message").getAsString().replaceAll("[\\p{Cntrl}§]", " ").strip();
        if (message.length()>2048) message = message.substring(0,2048);
        if (!req.has("done") || req.get("done").getAsBoolean()) {
            Task next = null;
            if (t.action.equals("plan") && req.has("planId") && (!req.has("ok") || req.get("ok").getAsBoolean())) {
                String id = UUID.fromString(req.get("planId").getAsString()).toString();
                Region region = Region.parse(server,t.payload);
                boolean terrain = terrainFlag(t.payload);
                if (terrain != terrainFlag(req)) throw new IllegalArgumentException("Terrain preview authorization mismatch");
                GhostPreview ghost = new GhostPreview(region,req.getAsJsonArray("ghost"),terrain);
                ServerPlayer viewer = t.owner.equals(CONSOLE) ? null : server.getPlayerList().getPlayer(UUID.fromString(t.owner));
                ghost.start(region.level(),viewer);
                previews.put(t.owner, new Preview(t.payload,id,ghost,System.nanoTime()));
                if (t.payload.get("auto").getAsBoolean()) {
                    next = new Task(t.owner,t.payload.get("name").getAsString(),"build","",t.payload);
                    message += " 已按本次授权提交自动施工。";
                } else {
                    message += " " + ghost.summary() + (viewer == null ? "" : " /wish preview 切换显示。");
                }
            }
            tasks.remove(t.owner);
            if (next != null) tasks.put(t.owner,next);
        }
        status.put(t.owner,message);
        if (t.owner.equals(CONSOLE)) ArchivoxBridge.LOG.info("[Archivox] {}",message);
        else server.getPlayerList().getPlayer(UUID.fromString(t.owner)).sendSystemMessage(Component.literal("[Archivox] " + message));
        return Map.of("ok",true);
    }

    static boolean terrainFlag(JsonObject req) {
        if (!req.has("terrain")) return false;
        if (!req.get("terrain").isJsonPrimitive() || !req.getAsJsonPrimitive("terrain").isBoolean()) {
            throw new IllegalArgumentException("terrain must be a boolean");
        }
        return req.get("terrain").getAsBoolean();
    }

    void authorize(MinecraftServer server, JsonObject req, String path) {
        // The existing local admin API has no chat identity. Never accept a caller-supplied owner.
        req.remove("wishOwner");
        if (!req.has("job")) return;
        Task t = current(server,req);
        if (terrainFlag(t.payload) != terrainFlag(req)) throw new IllegalArgumentException("Terrain authorization mismatch");
        if (path.equals("/validate")) return;
        if (t.consumed || !path.equals("/" + t.action)) throw new IllegalArgumentException("Unexpected wish operation");
        if (path.equals("/build")) {
            Preview preview = previews.get(t.owner);
            if (preview == null || !preview.planId.equals(req.get("id").getAsString())) {
                throw new IllegalArgumentException("Plan id does not match the player's preview");
            }
            for (String field : new String[]{"dimension","min","max"}) {
                if (!t.payload.get(field).equals(req.get(field))) throw new IllegalArgumentException("Selection changed");
            }
            preview.ghost.verify(req.getAsJsonArray("changes"));
            clear(t.owner,t.owner.equals(CONSOLE) ? null : server.getPlayerList().getPlayer(UUID.fromString(t.owner)));
        }
        t.consumed = true;
        req.addProperty("wishOwner", t.owner);
    }
}
