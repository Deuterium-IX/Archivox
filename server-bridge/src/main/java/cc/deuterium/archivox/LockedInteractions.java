package cc.deuterium.archivox;

import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.item.BucketItem;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.material.Fluids;
import net.minecraft.world.phys.HitResult;
import net.neoforged.bus.api.EventPriority;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.player.PlayerInteractEvent;
import net.neoforged.neoforge.event.level.BlockEvent;

/** Direct player actions only. Commands and mods writing the world directly bypass these events. */
final class LockedInteractions {
    private LockedInteractions() {}

    static void register() {
        // MapAccess handles and cancels selection wand clicks first at HIGHEST.
        var bus = NeoForge.EVENT_BUS;
        bus.addListener(EventPriority.HIGH, LockedInteractions::left);
        bus.addListener(EventPriority.HIGH, LockedInteractions::right);
        bus.addListener(EventPriority.HIGH, LockedInteractions::bucket);
        bus.addListener(EventPriority.HIGH, LockedInteractions::breaking);
        bus.addListener(EventPriority.HIGH, LockedInteractions::placing);
    }

    private static boolean blocked(ServerPlayer player, BlockPos pos) {
        try {
            RegionLocks.check(player.getUUID().toString(), player.level().dimension().location().toString(), pos);
            return false;
        } catch (IllegalArgumentException conflict) {
            player.displayClientMessage(Component.literal("[Archivox] 其他玩家正在与 Agent 编辑此区域"), true);
            return true;
        }
    }

    private static void left(PlayerInteractEvent.LeftClickBlock event) {
        if (event.getAction() == PlayerInteractEvent.LeftClickBlock.Action.START
                && event.getEntity() instanceof ServerPlayer p && blocked(p, event.getPos())) event.setCanceled(true);
    }

    private static void right(PlayerInteractEvent.RightClickBlock event) {
        if (event.getEntity() instanceof ServerPlayer p && blocked(p, event.getPos())) {
            event.setCancellationResult(InteractionResult.FAIL);
            event.setCanceled(true);
        }
    }

    // A bucket can affect the adjacent cell without triggering a placement event.
    private static void bucket(PlayerInteractEvent.RightClickItem event) {
        if (!(event.getEntity() instanceof ServerPlayer p)
                || !(event.getItemStack().getItem() instanceof BucketItem bucket)) return;
        boolean empty = bucket.content == Fluids.EMPTY;
        var hit = Item.getPlayerPOVHitResult(p.level(), p, empty ? ClipContext.Fluid.SOURCE_ONLY : ClipContext.Fluid.NONE);
        if (hit.getType() != HitResult.Type.BLOCK) return;
        BlockPos pos = hit.getBlockPos();
        if (blocked(p, pos) || (!empty && blocked(p, pos.relative(hit.getDirection())))) {
            event.setCancellationResult(InteractionResult.FAIL);
            event.setCanceled(true);
        }
    }

    private static void breaking(BlockEvent.BreakEvent event) {
        if (event.getPlayer() instanceof ServerPlayer p && blocked(p, event.getPos())) event.setCanceled(true);
    }

    private static void placing(BlockEvent.EntityPlaceEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer p)) return;
        if (event instanceof BlockEvent.EntityMultiPlaceEvent multi) {
            for (var snapshot : multi.getReplacedBlockSnapshots()) {
                if (blocked(p, snapshot.getPos())) {
                    event.setCanceled(true);
                    return;
                }
            }
        } else if (blocked(p, event.getPos())) event.setCanceled(true);
    }
}
