package com.lanstard.worldsmith.sim;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.Base64;
import java.util.BitSet;
import java.util.List;
import java.util.Map;

/** CPU-only HTTP worker. No access to Minecraft levels or game state. */
public final class ArchivoxTrials {
    private ArchivoxTrials() {}

    private static JsonObject action(String action) {
        JsonObject data = new JsonObject();
        data.addProperty("action", action);
        return data;
    }

    public static Object run(JsonObject input) throws IOException {
        JsonArray min = input.getAsJsonArray("min"), max = input.getAsJsonArray("max");
        int x0 = min.get(0).getAsInt(), y0 = min.get(1).getAsInt(), z0 = min.get(2).getAsInt();
        int x1 = max.get(0).getAsInt(), y1 = max.get(1).getAsInt(), z1 = max.get(2).getAsInt();
        if (x0 < -30000000 || x1 >= 30000000 || z0 < -30000000 || z1 >= 30000000 ||
            y0 < SimWorld.MIN_Y || y1 > SimWorld.MAX_Y || x0>x1 || y0>y1 || z0>z1 ||
            ((long)(x1>>4)-(x0>>4)+1)*((z1>>4)-(z0>>4)+1)>128)
            throw new IllegalArgumentException("Outside supported simulation bounds");
        int w=x1-x0+1, d=z1-z0+1, volume=w*d*(y1-y0+1);
        JsonArray palette = input.getAsJsonArray("palette"), candidates = input.getAsJsonArray("candidates");
        if (volume>2_097_152 || palette.size()>16384 || candidates.isEmpty() || candidates.size()>6)
            throw new IllegalArgumentException("Simulation budget exceeded");
        SimWorld world = new SimWorld(new SimAssetCatalog(null));
        char[] ids=new char[palette.size()];
        for (int i=0;i<ids.length;i++) {
            String state=palette.get(i).getAsString();
            if (state.length()>512) throw new IllegalArgumentException("Invalid palette state");
            ids[i]=world.blockId(state);
        }
        ByteBuffer source=ByteBuffer.wrap(Base64.getDecoder().decode(input.get("base").getAsString()))
                .order(ByteOrder.LITTLE_ENDIAN);
        if (source.remaining()!=volume*2) throw new IllegalArgumentException("Incomplete snapshot");
        SimWorld.Edit seed=world.new Edit(world.view());
        for(int i=0;i<volume;i++) {
            char id=ids[source.getChar()];
            if (id!=0) seed.set(x0+i%w,y0+i/(w*d),z0+i/w%d,id);
        }
        world.commit(world.view(),seed.finish(),"selection","import",false);
        List<Object> results=new ArrayList<>();
        for(int n=0;n<candidates.size();n++) {
            JsonObject branch=action("create");
            branch.addProperty("name","trial_"+n);
            branch.addProperty("from","main");
            branch.addProperty("switch",true);
            world.branch(branch);
            JsonArray rows=candidates.get(n).getAsJsonArray();
            if (rows.isEmpty() || rows.size()>98_304) throw new IllegalArgumentException("Invalid trial size");
            SimWorld.Edit edit=world.new Edit(world.view());
            BitSet seen=new BitSet(volume);
            for(var value:rows){
                JsonArray row=value.getAsJsonArray();
                int i=row.get(0).getAsInt();
                if(i<0 || i>=volume || seen.get(i)) throw new IllegalArgumentException("Bad trial position");
                seen.set(i);
                int x=x0+i%w,y=y0+i/(w*d),z=z0+i/w%d;
                if(world.view().block(x,y,z)!=ids[row.get(1).getAsInt()])
                    throw new IllegalArgumentException("WorldSmith snapshot conflict");
                edit.set(x,y,z,ids[row.get(2).getAsInt()]);
            }
            var commit=world.commit(world.view(),edit.finish(),"trial","replace",true);
            if(commit.blocks()!=rows.size()) throw new IllegalArgumentException("WorldSmith diff size mismatch");
            for(int pass=2;pass>=1;pass--){
                if(pass==1)world.history(action("undo"));
                for(var value:rows){
                    JsonArray row=value.getAsJsonArray();
                    int i=row.get(0).getAsInt();
                    if(world.view().block(x0+i%w,y0+i/(w*d),z0+i/w%d)!=ids[row.get(pass).getAsInt()])
                        throw new IllegalStateException("WorldSmith trial readback or undo failed");
                }
            }
            results.add(Map.of("branch","trial_"+n,"verified",true,"undone",true,"count",commit.blocks()));
        }
        return Map.of("engine","WorldSmith 0.5.1","trials",results);
    }
}
