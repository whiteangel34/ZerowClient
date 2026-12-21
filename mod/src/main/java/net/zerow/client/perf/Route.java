package net.zerow.client.perf;

import net.zerow.client.ZerowConfig;
import net.zerow.client.ZerowMod;

import java.io.IOException;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Fastest route to a server. Many servers answer on more than one address: IPv4 and IPv6, several
 * IPs, or regional entry points behind one name. Minecraft simply takes the first address DNS gives
 * it; ZerowClient opens a TCP connection to each one in parallel (twice, keeping the best time) and
 * connects through whichever answered fastest. That is the only routing a game client can choose:
 * the path between providers on the internet is decided by the providers, not by the PC.
 *
 * Results are kept for 10 minutes, so the server list and reconnects do not measure again.
 */
public final class Route {
    private Route() {}

    private static final long KEEP_MS = 10 * 60_000L;
    private static final int TIMEOUT_MS = 900;
    private static final int MAX_CANDIDATES = 8;

    private record Choice(InetAddress address, long micros, long firstMicros, long at) {}

    private static final Map<String, Choice> CACHE = new ConcurrentHashMap<>();
    private static final ExecutorService POOL = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "Zerow route probe");
        t.setDaemon(true);
        return t;
    });

    /** Last decision for the pause menu: "IPv6 · 23 ms" or similar, empty when there was nothing to choose. */
    public static volatile String lastNote = "";

    /**
     * The fastest address for host:port, or null to keep Minecraft's own choice (setting off, only one
     * address, nothing answered, or the host is a literal IP).
     */
    public static InetAddress fastest(String host, int port, InetAddress current) {
        if (!ZerowConfig.INSTANCE.fastRoute || host == null || host.isEmpty() || isLiteral(host)) return null;
        String key = host.toLowerCase(Locale.ROOT) + ":" + port;
        Choice cached = CACHE.get(key);
        long now = System.currentTimeMillis();
        if (cached != null && now - cached.at < KEEP_MS) return cached.address;

        InetAddress[] all;
        try {
            all = InetAddress.getAllByName(host);
        } catch (IOException e) {
            return null;
        }
        List<InetAddress> candidates = new ArrayList<>();
        for (InetAddress a : all) if (!candidates.contains(a) && candidates.size() < MAX_CANDIDATES) candidates.add(a);
        if (candidates.size() < 2) return null;

        List<CompletableFuture<Long>> probes = new ArrayList<>();
        for (InetAddress a : candidates) probes.add(CompletableFuture.supplyAsync(() -> probe(a, port), POOL));
        InetAddress best = null;
        long bestMicros = Long.MAX_VALUE, firstMicros = Long.MAX_VALUE;
        for (int i = 0; i < candidates.size(); i++) {
            long us;
            try {
                us = probes.get(i).get(TIMEOUT_MS * 2L + 200, TimeUnit.MILLISECONDS);
            } catch (Exception e) {
                us = Long.MAX_VALUE;
            }
            if (candidates.get(i).equals(current) || (current == null && i == 0)) firstMicros = us;
            if (us < bestMicros) { bestMicros = us; best = candidates.get(i); }
        }
        if (best == null) return null;

        CACHE.put(key, new Choice(best, bestMicros, firstMicros, now));
        String kind = best instanceof Inet6Address ? "IPv6" : "IPv4";
        lastNote = kind + " · " + (bestMicros / 1000) + " ms";
        ZerowMod.LOG.info("ZerowClient route for {}: {} ({} ms; Minecraft's pick {}; {} addresses tried)",
                host, best.getHostAddress(), bestMicros / 1000,
                firstMicros == Long.MAX_VALUE ? "did not answer" : (firstMicros / 1000) + " ms", candidates.size());
        return best;
    }

    /** TCP connect time in microseconds, best of two; Long.MAX_VALUE when the address does not answer. */
    private static long probe(InetAddress address, int port) {
        long best = Long.MAX_VALUE;
        for (int i = 0; i < 2; i++) {
            try (Socket s = new Socket()) {
                s.setTcpNoDelay(true);
                long t0 = System.nanoTime();
                s.connect(new InetSocketAddress(address, port), TIMEOUT_MS);
                best = Math.min(best, (System.nanoTime() - t0) / 1000);
            } catch (IOException e) {
                return best;
            }
        }
        return best;
    }

    private static boolean isLiteral(String host) {
        return host.matches("[0-9.]+") || host.indexOf(':') >= 0;
    }
}
