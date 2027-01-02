package cc.deuterium.archivox;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.logging.LogUtils;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import org.slf4j.Logger;

@Mod(value = "archivox_bridge", dist = Dist.DEDICATED_SERVER)
public final class ArchivoxBridge {
    static final Logger LOG = LogUtils.getLogger();
    static final Gson JSON = new Gson();
    private static final int MAX_BYTES = 32 * 1024 * 1024;
    private HttpServer http;
    private ExecutorService worker;
    private volatile boolean stopping;
    private volatile Job active;
    private final Wishes wishes = new Wishes();
    private final SnapshotUpdates updates = new SnapshotUpdates();
    private final MapAccess maps = new MapAccess();

    public ArchivoxBridge(net.neoforged.bus.api.IEventBus modBus) {
        modBus.addListener(cc.deuterium.archivox.fx.ConstructionBatch::requireOnServer);
        NeoForge.EVENT_BUS.addListener(wishes::register);
        NeoForge.EVENT_BUS.addListener(this::registerControl);
        NeoForge.EVENT_BUS.addListener(wishes::logout);
        maps.register();
        LockedInteractions.register();
        NeoForge.EVENT_BUS.addListener(this::start);
        NeoForge.EVENT_BUS.addListener(this::tick);
        NeoForge.EVENT_BUS.addListener(this::stop);
    }

    private void registerControl(RegisterCommandsEvent event) {
        var root = Commands.literal("wish").requires(Wishes::allowed);
        for (String action : new String[]{"pause", "resume", "abort", "progress"}) {
            root.then(Commands.literal(action).executes(ctx -> control(ctx.getSource(), action)));
        }
        event.getDispatcher().register(root);
    }

    private int control(CommandSourceStack source, String action) {
        Job job = active;
        try {
            if (!Wishes.allowed(source) || job == null || job.done.isDone() || job.edit == null) {
                throw new IllegalArgumentException("没有你正在执行的施工或撤销任务。");
            }
            var player = source.getPlayer();
            String owner = player == null ? "console" : player.getUUID().toString();
            String result = job.edit.control(owner, action);
            source.sendSystemMessage(Component.literal("[Archivox] " + result));
            return 1;
        } catch (IllegalArgumentException e) {
            source.sendFailure(Component.literal("[Archivox] " + e.getMessage()));
            return 0;
        }
    }

    private void start(ServerStartedEvent event) {
        String token = System.getenv("ARCHIVOX_TOKEN");
        if (token == null || token.isBlank() || token.length() < 16) {
            LOG.warn("Archivox disabled: supply ARCHIVOX_TOKEN (at least 16 characters)");
            return;
        }
        try {
            int port = Integer.parseInt(System.getenv().getOrDefault("ARCHIVOX_PORT", "18765"));
            byte[] expected = ("Bearer " + token).getBytes(StandardCharsets.UTF_8);
            http = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 16);
            // One HTTP worker serializes all operations. Only tick() may access the world.
            worker = Executors.newSingleThreadExecutor();
            http.setExecutor(worker);
            http.createContext("/", exchange -> handle(exchange, expected));
            http.start();
            wishes.enabled = true;
            LOG.info("Archivox listening on 127.0.0.1:{}", http.getAddress().getPort());
        } catch (Exception e) {
            LOG.error("Cannot start Archivox bridge", e);
        }
    }

    private void handle(HttpExchange exchange, byte[] expected) throws IOException {
        try (exchange) {
            String auth = exchange.getRequestHeaders().getFirst("Authorization");
            String path = exchange.getRequestURI().getPath();
            boolean personal = MapAccess.ROUTES.contains(path) || HistoryRequest.ROUTES.contains(path);
            if (personal) exchange.getResponseHeaders().set("Cache-Control", "no-store");
            if (!personal && (auth == null || !MessageDigest.isEqual(expected, auth.getBytes(StandardCharsets.UTF_8)))) {
                respond(exchange, 401, Map.of("error", "Unauthorized"));
                return;
            }
            if (!"POST".equals(exchange.getRequestMethod())) {
                respond(exchange, 405, Map.of("error", "POST required"));
                return;
            }
            int limit = personal ? 8192 : MAX_BYTES;
            byte[] bytes = exchange.getRequestBody().readNBytes(limit + 1);
            if (bytes.length > limit) {
                respond(exchange, 413, Map.of("error", "Request too large"));
                return;
            }
            JsonObject request;
            try {
                request = JsonParser.parseString(new String(bytes, StandardCharsets.UTF_8)).getAsJsonObject();
            } catch (RuntimeException ex) {
                respond(exchange, 400, Map.of("error", "Expected JSON object"));
                return;
            }
            if ("/simulate".equals(exchange.getRequestURI().getPath())) {
                try {
                    respond(exchange, 200, com.lanstard.worldsmith.sim.ArchivoxTrials.run(request));
                } catch (RuntimeException ex) {
                    respond(exchange, 409, Map.of("error","Simulation failed: " + ex.getMessage()));
                }
                return;
            }
            Job job = new Job(path, request);
            job.playerAuth = exchange.getRequestHeaders().getFirst("X-Archivox-Player");
            job.snapshot = exchange.getRequestHeaders().getFirst("X-Archivox-Snapshot");
            if (HistoryRequest.ROUTES.contains(path)) job.playerAuth = auth;
            else if (personal) job.personal = maps.new Request(path, request, auth);
            active = job;
            if (stopping) return;
            try {
                Object result = job.done.get();
                if (result instanceof MapAccess.Storage operation) {
                    try {
                        result = operation.run();
                    } catch (IllegalArgumentException | IllegalStateException ex) {
                        respond(exchange, 409, Map.of("error", String.valueOf(ex.getMessage())));
                        return;
                    } catch (IOException ex) {
                        respond(exchange, 500, Map.of("error", "Map storage unavailable"));
                        return;
                    }
                }
                respond(exchange, 200, result);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            } catch (ExecutionException ex) {
                int status = ex.getCause() instanceof SecurityException ? 401 : 409;
                respond(exchange, status, Map.of("error", String.valueOf(ex.getCause().getMessage())));
            } finally {
                active = null;
            }
        }
    }

    private void respond(HttpExchange exchange, int code, Object result) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        // Dense scans can exceed 100 MB. Avoid simultaneously materializing
        // the complete JSON string and its UTF-8 copy in the server heap.
        if (result instanceof Map<?,?> data && data.containsKey("blocks")) {
            exchange.sendResponseHeaders(code, 0);
            try (var writer = new java.io.BufferedWriter(new java.io.OutputStreamWriter(
                    exchange.getResponseBody(), StandardCharsets.UTF_8), 65536)) {
                JSON.toJson(result, writer);
            }
            return;
        }
        byte[] payload = JSON.toJson(result).getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(code, payload.length);
        exchange.getResponseBody().write(payload);
    }

    private void tick(ServerTickEvent.Post event) {
        wishes.tick(event.getServer());
        Job job = active;
        boolean editing = job != null && !job.done.isDone() && (job.path.equals("/build") || job.path.equals("/undo") || job.path.equals("/map/undo") || job.path.equals("/map/redo"));
        updates.tick(event.getServer(), editing);
        if (job == null || job.done.isDone()) return;
        try {
            Object result = job.advance(event.getServer(), wishes);
            if (result != null) {
                if (job.history != null) result = job.history.commit(job.edit,result);
                job.done.complete(result);
                if (editing) updates.committed(event.getServer(), job.edit);
            }
        } catch (Exception ex) {
            if (job.edit != null && job.edit.beginRollback(ex)) return;
            job.done.completeExceptionally(ex);
        }
    }

    private void stop(ServerStoppingEvent event) {
        stopping = true;
        RegionLocks.clear();
        Job job = active;
        if (job != null && !job.done.isDone()) {
            if (job.edit != null) job.edit.abort();
            job.done.completeExceptionally(new IllegalStateException("Server stopping"));
        }
        if (http != null) http.stop(0);
        if (worker != null) worker.shutdownNow();
    }

    private static final class Job {
        final String path;
        final JsonObject request;
        final CompletableFuture<Object> done = new CompletableFuture<>();
        Region.Scan scan;
        MapAccess.Request personal;
        ProtectedBoxes protectedBoxes;
        Edit edit;
        HistoryRequest history;
        String playerAuth;
        String snapshot;

        Job(String path, JsonObject request) {
            this.path = path;
            this.request = request;
        }

        Object advance(MinecraftServer server, Wishes wishes) throws Exception {
            if (personal != null) return personal.advance(server);
            return switch (path) {
                case "/map/history", "/map/compare" -> {
                    MapAccess.authenticate(server,playerAuth);
                    yield HistoryRequest.read(server,path,request);
                }
                case "/map/undo", "/map/redo" -> {
                    if (edit == null) {
                        var actor = MapAccess.authenticate(server,playerAuth);
                        snapshot = java.util.UUID.fromString(request.get("id").getAsString()).toString();
                        history = new HistoryRequest(server,actor,snapshot,path.substring(5));
                        edit = history.replay(server,actor,request);
                    }
                    yield edit.advance();
                }
                case "/poll" -> wishes.poll(server);
                case "/palette" -> {
                    if (request.has("player")) {
                        var world = server.getWorldPath(net.minecraft.world.level.storage.LevelResource.ROOT);
                        yield MaterialPolicy.read(world,java.util.UUID.fromString(request.get("player").getAsString())).describe();
                    }
                    yield Map.of("installed", Edit.installedDecorations(), "details", ModDetails.installed(),
                            "supported", Edit.supportedMaterials());
                }
                case "/reply" -> wishes.reply(server, request);
                case "/player", "/selection" -> Players.inspect(server, request, path.equals("/selection"));
                case "/scan", "/surface" -> {
                    boolean surface = path.equals("/surface");
                    if (scan == null) {
                        Region area = Region.parse(server, request, surface);
                        protectedBoxes = new ProtectedBoxes(area);
                        scan = new Region.Scan(area, surface);
                    }
                    Object result = scan.advance();
                    if (result == null) yield null;
                    if (surface) yield Map.of("blocks", ((Map<?,?>)result).get("blocks"),
                            "obstructions", ((Map<?,?>)result).get("obstructions"), "protectedBoxes", protectedBoxes.describe());
                    yield Map.of("blocks", ((Map<?,?>) result).get("blocks"), "protectedBoxes", protectedBoxes.describe());
                }
                case "/build", "/undo", "/validate" -> {
                    if (edit == null) {
                        wishes.authorize(server, request, path);
                        java.util.UUID actor = null;
                        if (playerAuth != null || snapshot != null) {
                            if (snapshot == null || request.has("job")) throw new IllegalArgumentException("Expected saved selection");
                            actor = MapAccess.authenticate(server, playerAuth);
                            playerAuth = null;
                            if (!path.equals("/validate")) {
                                history = new HistoryRequest(server,actor,snapshot,path.substring(1));
                                if (path.equals("/undo")) history.verifyUndo(request.get("id").getAsString());
                            }
                        }
                        edit = new Edit(server, request, path, actor, snapshot);
                    }
                    yield edit.advance();
                }
                default -> throw new IllegalArgumentException("Unknown route");
            };
        }
    }
}
