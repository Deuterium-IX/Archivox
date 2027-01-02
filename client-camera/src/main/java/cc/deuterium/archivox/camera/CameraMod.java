package cc.deuterium.archivox.camera;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.logging.LogUtils;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import net.minecraft.client.CameraType;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.RenderFrameEvent;
import net.neoforged.neoforge.common.NeoForge;
import org.slf4j.Logger;

@Mod(value="archivox_camera", dist=Dist.CLIENT)
public final class CameraMod {
    private static final Logger LOG = LogUtils.getLogger();
    private static final String HOST = "127.0.0.1";
    private static final int PORT = 25590;
    private Path dir;
    private long id, started, settled, nextPoll, nextLog;
    private String action;
    private boolean connecting;
    private JsonObject request;
    private int frames;
    private ClientCatalog catalog;

    public CameraMod() {
        if (!"1".equals(System.getenv("ARCHIVOX_CAMERA"))) return;
        NeoForge.EVENT_BUS.addListener(this::tick);
        NeoForge.EVENT_BUS.addListener(this::frame);
        LOG.info("Archivox Camera enabled for loopback tests");
    }

    private void poll(Minecraft mc, long now) throws IOException {
        if (dir == null) {
            dir = mc.gameDirectory.toPath().resolve("archivox-camera");
            Files.createDirectories(dir);
        }
        if (now < nextPoll) return;
        nextPoll = now + 100;
        Path file = dir.resolve("request.json");
        if (!Files.isRegularFile(file) || Files.size(file)>8192) return;
        JsonObject data = JsonParser.parseString(Files.readString(file)).getAsJsonObject();
        long fresh = data.get("id").getAsLong();
        if (fresh<=0 || fresh==id) return;
        id = fresh;
        catalog = null;
        request = data;
        started = now;
        settled = 0;
        frames = 0;
        nextLog = 0;
        connecting = false;
        action = data.get("action").getAsString();
        LOG.info("Archivox Camera {} {}",id,action);
    }

    private void tick(ClientTickEvent.Post event) {
        Minecraft mc = Minecraft.getInstance();
        long now = System.nanoTime()/1_000_000;
        try {
            poll(mc,now);
            if (action == null) return;
            if (action.equals("stop")) {
                reply(null);
                mc.stop();
                return;
            }
            if (now-started > (action.equals("connect")?150000:45000)) {
                reply("Timeout waiting for "+action);
                return;
            }
            if (now>=nextLog) {
                nextLog=now+5000;
                LOG.info("Archivox Camera waiting {} screen={} loaded={} overlay={} player={} time={}",
                    action,mc.screen==null?"none":mc.screen.getClass().getName(),mc.isGameLoadFinished(),
                    mc.getOverlay()!=null,mc.player==null?"none":mc.player.position(),mc.level==null?-1:mc.level.getDayTime());
            }
            if (!mc.isGameLoadFinished() || mc.getOverlay()!=null) return;
            if (action.equals("connect") && mc.level==null && !connecting) {
                mc.options.pauseOnLostFocus=false;
                connecting=true;
                var data = new ServerData("Archivox",HOST+":"+PORT,ServerData.Type.OTHER);
                ConnectScreen.startConnecting(new TitleScreen(),mc,new ServerAddress(HOST,PORT),data,false,null);
                return;
            }
            if (mc.player==null || mc.level==null || mc.getConnection()==null) return;
            if (!local(mc)) {
                reply("Camera requires local Archivox server");
                return;
            }
            if (action.equals("connect")) {
                if (mc.level.hasChunkAt(mc.player.blockPosition())) reply(null);
                return;
            }
            if (action.equals("catalog")) {
                if (catalog == null) catalog = new ClientCatalog(mc);
                if (catalog.advance(dir)) {
                    catalog = null;
                    reply(null);
                }
                return;
            }
            // Fixed fixtures only, enabled solely in the isolated local camera profile.
            if (action.equals("workstation")) {
                if (settled!=0 || mc.gameMode==null || !mc.player.isCreative()) return;
                var pos = new net.minecraft.core.BlockPos(request.get("bx").getAsInt(),
                    request.get("by").getAsInt(), request.get("bz").getAsInt());
                if (!mc.level.hasChunkAt(pos) || !mc.player.canInteractWithBlock(pos, 0)) return;
                var id = net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(mc.level.getBlockState(pos).getBlock());
                if (!java.util.Set.of("minecraft:crafting_table","minecraft:loom","minecraft:stonecutter",
                        "minecraft:smithing_table","minecraft:cartography_table","minecraft:grindstone").contains(id.toString())) {
                    reply("Not a supported workstation");
                    return;
                }
                if (!mc.player.getMainHandItem().isEmpty() || mc.screen!=null) {
                    reply("Need empty hand and no open screen");
                    return;
                }
                mc.gameMode.useItemOn(mc.player,net.minecraft.world.InteractionHand.MAIN_HAND,
                    new net.minecraft.world.phys.BlockHitResult(pos.getCenter().add(0,.5,0),
                        net.minecraft.core.Direction.UP,pos,false));
                settled=now;
                return;
            }
            if (action.equals("fx-on") || action.equals("fx-off") || action.equals("fx-status")) {
                mc.getConnection().sendCommand("axanim " + action.substring(3));
                reply(null);
                return;
            }
            if (action.equals("map-pair") || action.equals("map-wand")) {
                mc.getConnection().sendCommand(action.equals("map-pair") ? "axmap pair" : "axmap wand");
                reply(null);
                return;
            }
            if (action.equals("map-axe") || action.equals("map-reset")) {
                mc.player.getInventory().selected = action.equals("map-axe") ? 8 : 0;
                reply(null);
                return;
            }
            if (action.equals("map-pier") || action.equals("map-inn") || action.equals("map-roof")
                    || action.equals("wand-first") || action.equals("wand-second")) {
                var pos = switch(action) {
                    case "wand-first","wand-second" -> mc.player.blockPosition().below();
                    case "map-pier" -> new net.minecraft.core.BlockPos(-159,65,-71);
                    case "map-inn" -> new net.minecraft.core.BlockPos(-105,84,-90);
                    default -> new net.minecraft.core.BlockPos(-115,84,-90);
                };
                if (!mc.player.getMainHandItem().is(net.minecraft.world.item.Items.WOODEN_AXE)
                    || mc.gameMode==null || !mc.player.blockPosition().equals(pos.above())
                    || mc.level.isEmptyBlock(pos)) return;
                var up = net.minecraft.core.Direction.UP;
                if (action.equals("map-pier") || action.equals("wand-first")) mc.gameMode.startDestroyBlock(pos,up);
                else mc.gameMode.useItemOn(mc.player,net.minecraft.world.InteractionHand.MAIN_HAND,
                    new net.minecraft.world.phys.BlockHitResult(pos.getCenter().add(0,.5,0),up,pos,false));
                reply(null);
                return;
            }
            if (action.equals("axe1") || action.equals("axe2")) {
                boolean first = action.equals("axe1");
                var pos = first ? new net.minecraft.core.BlockPos(4,-61,4) : new net.minecraft.core.BlockPos(27,-38,27);
                if (!mc.player.getMainHandItem().is(net.minecraft.world.item.Items.WOODEN_AXE)
                    || mc.gameMode==null || !mc.player.blockPosition().equals(pos.above())
                    || mc.level.isEmptyBlock(pos)) return;
                var up = net.minecraft.core.Direction.UP;
                if (first) mc.gameMode.startDestroyBlock(pos,up);
                else mc.gameMode.useItemOn(mc.player,net.minecraft.world.InteractionHand.MAIN_HAND,
                    new net.minecraft.world.phys.BlockHitResult(pos.getCenter().add(0,.5,0),up,pos,false));
                reply(null);
                return;
            }
            if (action.startsWith("wish-")) {
                String cmd = switch(action) {
                    case "wish-plan" -> "wish we 设计一座石质街心花园，铺装小径和灯柱";
                    case "wish-build" -> "wish build";
                    case "wish-preview" -> "wish preview";
                    case "wish-undo" -> "wish undo";
                    default -> throw new IllegalArgumentException("Unsupported fixture");
                };
                mc.getConnection().sendCommand(cmd);
                reply(null);
                return;
            }
            if (!action.equals("shot")) {
                reply("Unsupported camera action");
                return;
            }
            if (!ready(mc)) {
                settled=0;
                frames=0;
                return;
            }
            if (mc.screen!=null) mc.setScreen(null);
            mc.options.hideGui=true;
            mc.options.setCameraType(CameraType.FIRST_PERSON);
            mc.player.setYRot(request.get("yaw").getAsFloat());
            mc.player.setXRot(request.get("pitch").getAsFloat());
            mc.player.yRotO=mc.player.getYRot();
            mc.player.xRotO=mc.player.getXRot();
            if (settled==0) settled=now;
        } catch (Exception e) {
            fail(e);
        }
    }

    private boolean local(Minecraft mc) {
        return mc.getConnection()!=null && mc.getConnection().getConnection().getRemoteAddress() instanceof InetSocketAddress remote
            && remote.getPort()==PORT && remote.getAddress()!=null && HOST.equals(remote.getAddress().getHostAddress());
    }

    private boolean ready(Minecraft mc) {
        if (mc.player==null || mc.level==null || !mc.player.isSpectator() || mc.getCameraEntity()!=mc.player) return false;
        if (!mc.level.hasChunkAt(mc.player.blockPosition())) return false;
        long time=Math.floorMod(mc.level.getDayTime(),24000L);
        if ((time>=13000 && time<23000)!=request.get("night").getAsBoolean()) return false;
        return mc.player.distanceToSqr(request.get("x").getAsDouble(),request.get("y").getAsDouble(),
            request.get("z").getAsDouble())<=0.04;
    }

    private void frame(RenderFrameEvent.Post event) {
        boolean workstation="workstation".equals(action);
        if ((!workstation && !"shot".equals(action)) || settled==0) return;
        Minecraft mc=Minecraft.getInstance();
        try {
            if (mc.getOverlay()!=null || mc.player==null || !local(mc)) return;
            if (workstation) {
                if (!(mc.screen instanceof net.minecraft.client.gui.screens.inventory.AbstractContainerScreen<?>)) return;
            } else if (mc.screen!=null || !ready(mc)) return;
            if (++frames<8 || System.nanoTime()/1_000_000-settled<1500) return;
            if (mc.levelRenderer.countRenderedSections()==0 || !mc.level.isLightUpdateQueueEmpty()) return;
            Path tmp=dir.resolve(id+".tmp.png");
            try (var shot=Screenshot.takeScreenshot(mc.getMainRenderTarget())) {
                shot.writeToFile(tmp);
            }
            move(tmp,dir.resolve(id+".png"));
            if (workstation) {
                LOG.info("Archivox workstation verified {}",mc.screen.getClass().getSimpleName());
                mc.player.closeContainer();
            }
            reply(null);
        } catch (Exception e) {
            fail(e);
        }
    }

    private static void move(Path from,Path to) throws IOException {
        Files.move(from,to,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);
    }

    private void reply(String error) throws IOException {
        JsonObject data=new JsonObject();
        data.addProperty("id",id);
        data.addProperty("ok",error==null);
        if (error!=null) data.addProperty("error",error);
        if (error==null && "shot".equals(action)) {
            var mc=Minecraft.getInstance();
            data.addProperty("dayTime",mc.level.getDayTime());
            data.addProperty("x",mc.player.getX());
            data.addProperty("y",mc.player.getY());
            data.addProperty("z",mc.player.getZ());
            data.addProperty("yaw",mc.player.getYRot());
            data.addProperty("pitch",mc.player.getXRot());
        }
        Path tmp=dir.resolve("response.tmp");
        Files.writeString(tmp,data.toString());
        move(tmp,dir.resolve("response.json"));
        LOG.info("Archivox Camera reply {}",data);
        action=null;
    }

    private void fail(Exception e) {
        LOG.warn("Archivox Camera error",e);
        if (action!=null) {
            try { reply(e.getClass().getSimpleName()); }
            catch (IOException io) { LOG.error("Cannot send camera reply",io); }
        }
    }
}
