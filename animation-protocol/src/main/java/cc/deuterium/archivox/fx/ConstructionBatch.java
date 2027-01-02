package cc.deuterium.archivox.fx;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import net.minecraft.core.BlockPos;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;
import net.neoforged.neoforge.network.registration.HandlerThread;

/** Play-phase, strictly server to client. No world mutation or client acknowledgements. */
public record ConstructionBatch(ResourceLocation dimension, UUID job, int action, int duration,
                                List<Entry> entries) implements CustomPacketPayload {
    public static final int FALL = 0, RISE = 1, LAND = 2, CLEAR = 3;
    public static final int MAX_ENTRIES = 64;
    public record Entry(BlockPos pos, BlockState state, int height) {}
    public static final Type<ConstructionBatch> TYPE =
            new Type<>(ResourceLocation.fromNamespaceAndPath("archivox", "construction_v1"));
    public static final StreamCodec<RegistryFriendlyByteBuf, ConstructionBatch> CODEC =
            StreamCodec.ofMember(ConstructionBatch::write, ConstructionBatch::read);

    public ConstructionBatch {
        entries = List.copyOf(entries);
        if (action < FALL || action > CLEAR || (duration != 8 && duration != 16) ||
            entries.size() > MAX_ENTRIES || (action == CLEAR) != entries.isEmpty()) {
            throw new IllegalArgumentException("Invalid construction batch");
        }
    }

    @Override public Type<ConstructionBatch> type() { return TYPE; }

    public static void register(RegisterPayloadHandlersEvent event, Consumer<ConstructionBatch> receive) {
        // Let the same client visit other servers without the bridge.
        event.registrar("1").optional().executesOn(HandlerThread.MAIN)
                .playToClient(TYPE, CODEC, (batch, context) -> receive.accept(batch));
    }

    public static void requireOnServer(RegisterPayloadHandlersEvent event) {
        event.registrar("1").playToClient(TYPE, CODEC, (batch, context) -> {});
    }

    private void write(RegistryFriendlyByteBuf buf) {
        buf.writeResourceLocation(dimension);
        buf.writeUUID(job);
        buf.writeByte(action);
        buf.writeByte(duration);
        buf.writeByte(entries.size());
        for (Entry e : entries) {
            buf.writeBlockPos(e.pos);
            // Same synchronized state IDs as vanilla block updates, including mod states.
            buf.writeVarInt(Block.getId(e.state));
            buf.writeByte(e.height);
        }
    }

    private static ConstructionBatch read(RegistryFriendlyByteBuf buf) {
        var dimension = buf.readResourceLocation();
        var job = buf.readUUID();
        int action = buf.readUnsignedByte(), duration = buf.readUnsignedByte(), size = buf.readUnsignedByte();
        if (size > MAX_ENTRIES) throw new IllegalArgumentException("Too many animation entries");
        List<Entry> entries = new ArrayList<>(size);
        for (int i = 0; i < size; i++) {
            var pos = buf.readBlockPos();
            int id = buf.readVarInt(), height = buf.readUnsignedByte();
            var state = Block.BLOCK_STATE_REGISTRY.byId(id);
            if (state == null || state.isAir() || height > 7 || (action == LAND) != (height == 0)) {
                throw new IllegalArgumentException("Invalid animation state");
            }
            entries.add(new Entry(pos, state, height));
        }
        return new ConstructionBatch(dimension, job, action, duration, entries);
    }
}
