package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.llamalad7.mixinextras.sugar.Local;
import io.netty.bootstrap.AbstractBootstrap;
import io.netty.bootstrap.Bootstrap;
import io.netty.channel.ChannelFuture;
import io.netty.channel.ChannelHandler;
import net.minecraft.network.ClientConnection;
import net.zerow.client.net.PrivateConnection;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

import java.net.InetAddress;
import java.net.InetSocketAddress;

/** Private connection: every connection to a server goes to the SOCKS5 proxy instead (see PrivateConnection). */
@Mixin(ClientConnection.class)
public class ClientConnectionProxyMixin {
    private static final String CONNECT = "connect(Ljava/net/InetSocketAddress;Lnet/minecraft/network/NetworkingBackend;Lnet/minecraft/network/ClientConnection;)Lio/netty/channel/ChannelFuture;";

    @WrapOperation(method = CONNECT, at = @At(value = "INVOKE", remap = false,
            target = "Lio/netty/bootstrap/Bootstrap;handler(Lio/netty/channel/ChannelHandler;)Lio/netty/bootstrap/AbstractBootstrap;"))
    private static AbstractBootstrap<?, ?> zerow$socksHandshake(Bootstrap bootstrap, ChannelHandler handler, Operation<AbstractBootstrap<?, ?>> original,
                                                                @Local(argsOnly = true) InetSocketAddress target) {
        return original.call(bootstrap, PrivateConnection.applies(target) ? PrivateConnection.wrap(handler, target) : handler);
    }

    @WrapOperation(method = CONNECT, at = @At(value = "INVOKE", remap = false,
            target = "Lio/netty/bootstrap/Bootstrap;connect(Ljava/net/InetAddress;I)Lio/netty/channel/ChannelFuture;"))
    private static ChannelFuture zerow$toProxy(Bootstrap bootstrap, InetAddress address, int port, Operation<ChannelFuture> original,
                                               @Local(argsOnly = true) InetSocketAddress target) {
        if (!PrivateConnection.applies(target)) return original.call(bootstrap, address, port);
        return PrivateConnection.connectViaProxy((a, p) -> original.call(bootstrap, a, p));
    }
}
