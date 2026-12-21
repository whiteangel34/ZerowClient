package net.zerow.client.mixin;

import com.llamalad7.mixinextras.injector.ModifyReturnValue;
import net.minecraft.client.network.Address;
import net.minecraft.client.network.AllowedAddressResolver;
import net.minecraft.client.network.BlockListChecker;
import net.zerow.client.perf.Route;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Optional;

/** Connects through the server address that answers fastest (see {@link Route}); the block list still applies. */
@Mixin(AllowedAddressResolver.class)
public class AllowedAddressResolverMixin {
    @Shadow @Final private BlockListChecker blockListChecker;

    @ModifyReturnValue(method = "resolve", at = @At("RETURN"))
    private Optional<Address> zerow$fastest(Optional<Address> original) {
        if (original.isEmpty()) return original;
        try {
            Address a = original.get();
            InetAddress current = a.getInetSocketAddress().getAddress();
            InetAddress best = Route.fastest(a.getHostName(), a.getPort(), current);
            if (best == null || best.equals(current)) return original;
            Address alt = Address.create(new InetSocketAddress(best, a.getPort()));
            return blockListChecker.isAllowed(alt) ? Optional.of(alt) : original;
        } catch (RuntimeException e) {
            return original;   // never stand between the player and the server
        }
    }
}
