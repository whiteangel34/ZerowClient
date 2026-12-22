package net.zerow.client.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.network.ClientCommonNetworkHandler;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.network.ClientConnection;
import net.minecraft.network.packet.c2s.common.ResourcePackStatusC2SPacket;
import net.minecraft.network.packet.s2c.common.ResourcePackSendS2CPacket;
import net.minecraft.network.packet.s2c.common.ServerTransferS2CPacket;
import net.minecraft.text.Text;
import net.zerow.client.net.IpGuard;
import org.jetbrains.annotations.Nullable;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/** IP guard for resource packs from other websites and transfers to other servers (see IpGuard). */
@Mixin(ClientCommonNetworkHandler.class)
public abstract class IpGuardNetworkMixin {
    @Shadow @Final protected MinecraftClient client;
    @Shadow @Final protected ClientConnection connection;
    @Shadow @Final @Nullable protected ServerInfo serverInfo;

    @Shadow public abstract void onResourcePackSend(ResourcePackSendS2CPacket packet);
    @Shadow public abstract void onServerTransfer(ServerTransferS2CPacket packet);

    @Unique private final Set<UUID> zerow$packOk = new HashSet<>();
    @Unique private boolean zerow$transferOk;

    @Inject(method = "onResourcePackSend", at = @At("HEAD"), cancellable = true)
    private void zerow$guardPack(ResourcePackSendS2CPacket packet, CallbackInfo ci) {
        if (!client.isOnThread() || serverInfo == null) return;            // Minecraft moves it to the render thread first
        if (serverInfo.getResourcePackPolicy() == ServerInfo.ResourcePackPolicy.DISABLED) return;   // nothing gets downloaded anyway
        String server = IpGuard.serverHost(serverInfo.address);
        String host = IpGuard.host(packet.url());
        if (zerow$packOk.contains(packet.id()) || !IpGuard.packNeedsConsent(server, host)) return;
        ci.cancel();
        Screen back = client.currentScreen;
        client.setScreen(IpGuard.packScreen(server, host, packet.required(), yes -> {
            client.setScreen(back);
            if (yes) {
                IpGuard.trust("pack", server, host);
                zerow$packOk.add(packet.id());
                onResourcePackSend(packet);
            } else {
                connection.send(new ResourcePackStatusC2SPacket(packet.id(), ResourcePackStatusC2SPacket.Status.DECLINED));
                if (packet.required()) connection.disconnect(Text.translatable("multiplayer.requiredTexturePrompt.disconnect"));
            }
        }));
    }

    @Inject(method = "onServerTransfer", at = @At("HEAD"), cancellable = true)
    private void zerow$guardTransfer(ServerTransferS2CPacket packet, CallbackInfo ci) {
        if (!client.isOnThread() || serverInfo == null || zerow$transferOk) return;
        String server = IpGuard.serverHost(serverInfo.address);
        String target = packet.host().toLowerCase(java.util.Locale.ROOT);
        if (!IpGuard.transferNeedsConsent(server, target)) return;
        ci.cancel();
        Screen back = client.currentScreen;
        client.setScreen(IpGuard.transferScreen(server, target, yes -> {
            if (yes) {
                IpGuard.trust("move", server, target);
                zerow$transferOk = true;
                client.setScreen(back);
                onServerTransfer(packet);
            } else {
                connection.disconnect(Text.literal("You chose not to move to " + target + ", so you left " + server + "."));
            }
        }));
    }
}
