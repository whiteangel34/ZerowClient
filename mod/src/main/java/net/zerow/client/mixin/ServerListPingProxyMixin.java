package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.llamalad7.mixinextras.sugar.Local;
import io.netty.bootstrap.AbstractBootstrap;
import io.netty.bootstrap.Bootstrap;
import io.netty.channel.ChannelFuture;
import io.netty.channel.ChannelHandler;
import net.minecraft.client.network.MultiplayerServerListPinger;
import net.zerow.client.net.PrivateConnection;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

import java.net.InetAddress;
import java.net.InetSocketAddress;

/**
 * Private connection for the server list's legacy ping: when a modern ping fails, Minecraft tries
 * an old-style ping with its own connection, which must not go to the server directly either.
 */
@Mixin(MultiplayerServerListPinger.class)
public class ServerListPingProxyMixin {
    private static final String PING = "ping(Ljava/net/InetSocketAddress;Lnet/minecraft/client/network/ServerAddress;Lnet/minecraft/client/network/ServerInfo;Lnet/minecraft/network/NetworkingBackend;)V";

    @WrapOperation(method = PING, at = @At(value = "INVOKE", remap = false,
            target = "Lio/netty/bootstrap/Bootstrap;handler(Lio/netty/channel/ChannelHandler;)Lio/netty/bootstrap/AbstractBootstrap;"))
    private AbstractBootstrap<?, ?> zerow$socksHandshake(Bootstrap bootstrap, ChannelHandler handler, Operation<AbstractBootstrap<?, ?>> original,
                                                         @Local(argsOnly = true) InetSocketAddress target) {
        return original.call(bootstrap, PrivateConnection.applies(target) ? PrivateConnection.wrap(handler, target) : handler);
    }

    @WrapOperation(method = PING, at = @At(value = "INVOKE", remap = false,
            target = "Lio/netty/bootstrap/Bootstrap;connect(Ljava/net/InetAddress;I)Lio/netty/channel/ChannelFuture;"))
    private ChannelFuture zerow$toProxy(Bootstrap bootstrap, InetAddress address, int port, Operation<ChannelFuture> original,
                                        @Local(argsOnly = true) InetSocketAddress target) {
        if (!PrivateConnection.applies(target)) return original.call(bootstrap, address, port);
        return PrivateConnection.connectViaProxy((a, p) -> original.call(bootstrap, a, p));
    }
}
