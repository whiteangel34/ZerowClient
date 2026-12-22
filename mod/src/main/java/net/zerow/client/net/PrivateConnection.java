package net.zerow.client.net;

import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import io.netty.channel.Channel;
import io.netty.channel.ChannelDuplexHandler;
import io.netty.channel.ChannelHandler;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelPromise;

import java.io.IOException;
import java.net.Authenticator;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.PasswordAuthentication;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Private connection: game connections to servers go through a SOCKS5 proxy (a VPN provider's
 * SOCKS5 server, your own server, ...), so the server only ever sees the proxy's address.
 *
 * Kill switch: when it is on, a server connection never falls back to a direct one. If the proxy
 * cannot be reached or refuses, the connection fails instead.
 *
 * Covers joining servers and pinging them in the server list. Resource-pack and skin downloads
 * use Minecraft's own proxy setting, which the launcher sets to the same proxy (--proxyHost).
 * Your own PC and LAN addresses (single player, LAN worlds, worlds of friends through ZerowClient's
 * tunnel) stay direct.
 *
 * Set up by the launcher: -Dzerow.proxy=host:port, credentials through the launcher link
 * (never on the command line).
 */
public final class PrivateConnection {
    // own logger: this class also runs before Minecraft (pre-launch), so it must not touch game classes
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger("ZerowClient");
    private static final String HOST;
    private static final int PORT;
    /** Test runs only: also route local addresses through the proxy. */
    private static final boolean ALL = Boolean.getBoolean("zerow.proxy.all");
    private static volatile String user = "";
    private static volatile String pass = "";

    static {
        String spec = System.getProperty("zerow.proxy", "").trim();
        int i = spec.lastIndexOf(':');
        String host = "";
        int port = 0;
        if (i > 0) {
            host = spec.substring(0, i).replace("[", "").replace("]", "");
            try { port = Integer.parseInt(spec.substring(i + 1)); } catch (NumberFormatException e) { port = 0; }
        }
        HOST = host;
        PORT = port > 0 && port < 65536 ? port : 0;
        if (enabled()) {
            LOG.info("Private connection: server connections go through the proxy (kill switch on)");
            // the login comes from the launcher in the environment: not on the command line,
            // which Minecraft copies into crash reports
            String u = System.getenv("ZEROW_PROXY_USER"), p = System.getenv("ZEROW_PROXY_PASS");
            user = u == null ? "" : u;
            pass = p == null ? "" : p;
            // Without an answer here, Java logs in to a SOCKS proxy with the computer's user name
            // (your Windows account name). Always answer with the configured login instead.
            Authenticator.setDefault(new Authenticator() {
                @Override
                protected PasswordAuthentication getPasswordAuthentication() {
                    if (!String.valueOf(getRequestingProtocol()).toUpperCase(java.util.Locale.ROOT).startsWith("SOCKS")) return null;
                    return new PasswordAuthentication(user, pass.toCharArray());
                }
            });
        }
    }

    /** Called at mod start so the authenticator is in place before Minecraft's first web request. */
    public static void init() {
    }

    private PrivateConnection() {
    }

    public static boolean enabled() {
        return !HOST.isEmpty() && PORT > 0;
    }

    /** Server connections that must go through the proxy. */
    public static boolean applies(InetSocketAddress target) {
        if (!enabled() || target == null) return false;
        if (ALL) return true;
        InetAddress a = target.getAddress();
        if (a == null) return true;     // unresolved: never connect directly
        return !(a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress()
                || (a instanceof Inet6Address && (a.getAddress()[0] & 0xFE) == 0xFC));   // fc00::/7 private
    }

    /** From the launcher link. Also used by Minecraft's downloads (pack, skins) through the SOCKS proxy. */
    public static void setCredentials(String u, String p) {
        user = u == null ? "" : u;
        pass = p == null ? "" : p;
    }

    /** Shown as is on Minecraft's disconnect screen (no "java.io.IOException:" in front). */
    public static final class Failure extends IOException {
        public Failure(String message, Throwable cause) { super(message, cause); }
        @Override public String toString() { return getMessage(); }
    }

    public static String describe() { return HOST + ":" + PORT; }

    public static InetSocketAddress proxyAddress() throws IOException {
        InetSocketAddress p = new InetSocketAddress(HOST, PORT);
        if (p.isUnresolved()) throw new Failure("Private connection: can't find the proxy " + HOST + ". Nothing was sent to the server (kill switch).", null);
        return p;
    }

    /** Connects to the proxy instead of the server; a clear error (and no direct connection) if that fails. */
    public static io.netty.channel.ChannelFuture connectViaProxy(java.util.function.BiFunction<InetAddress, Integer, io.netty.channel.ChannelFuture> connect) {
        InetSocketAddress proxy;
        try {
            proxy = proxyAddress();
        } catch (IOException e) {
            throw new java.io.UncheckedIOException(e);       // kill switch: no direct connection
        }
        io.netty.channel.ChannelFuture f = connect.apply(proxy.getAddress(), proxy.getPort());
        // Minecraft shows the cause of an error, so Netty's message only goes to the log
        ChannelPromise p = f.channel().newPromise();
        f.addListener(r -> {
            if (r.isSuccess()) p.trySuccess();
            else {
                LOG.warn("Private connection: proxy unreachable: {}", String.valueOf(r.cause()));
                p.tryFailure(new Failure("Private connection: can't reach your proxy " + describe() + ". Nothing was sent to the server (kill switch).", null));
            }
        });
        return p;
    }

    /** Puts the SOCKS5 handshake in front of Minecraft's own handlers. */
    public static ChannelHandler wrap(ChannelHandler minecraft, InetSocketAddress target) {
        return new ChannelInitializer<Channel>() {
            @Override
            protected void initChannel(Channel ch) {
                ch.pipeline().addLast(minecraft);
                ch.pipeline().addFirst("zerow_private", new Socks5(target));
            }
        };
    }

    /** Minimal SOCKS5 client (RFC 1928 / 1929): no-auth or username/password, CONNECT. */
    static final class Socks5 extends ChannelDuplexHandler {
        private enum State { GREETING, AUTH, CONNECT, DONE }

        private final InetSocketAddress target;
        private State state = State.GREETING;
        private ByteBuf in;
        private final List<Object[]> pending = new ArrayList<>();
        private boolean flushWanted;

        Socks5(InetSocketAddress target) {
            this.target = target;
        }

        @Override
        public void channelActive(ChannelHandlerContext ctx) throws Exception {
            in = ctx.alloc().buffer(64);
            boolean auth = !user.isEmpty();
            ctx.writeAndFlush(Unpooled.wrappedBuffer(auth ? new byte[]{5, 2, 0, 2} : new byte[]{5, 1, 0}));
            ctx.executor().schedule(() -> { if (state != State.DONE) fail(ctx, "the proxy did not answer"); }, 10, TimeUnit.SECONDS);
            super.channelActive(ctx);
        }

        @Override
        public void channelRead(ChannelHandlerContext ctx, Object msg) throws Exception {
            if (state == State.DONE) { super.channelRead(ctx, msg); return; }
            ByteBuf b = (ByteBuf) msg;
            try { in.writeBytes(b); } finally { b.release(); }
            step(ctx);
        }

        private void step(ChannelHandlerContext ctx) {
            while (true) {
                switch (state) {
                    case GREETING -> {
                        if (in.readableBytes() < 2) return;
                        int ver = in.readByte(), method = in.readByte() & 0xFF;
                        if (ver != 5) { fail(ctx, "this is not a SOCKS5 proxy"); return; }
                        if (method == 0) { sendConnect(ctx); state = State.CONNECT; }
                        else if (method == 2 && !user.isEmpty()) { sendAuth(ctx); state = State.AUTH; }
                        else { fail(ctx, user.isEmpty() ? "the proxy needs a username and password" : "the proxy refused every login method"); return; }
                    }
                    case AUTH -> {
                        if (in.readableBytes() < 2) return;
                        in.readByte();
                        if (in.readByte() != 0) { fail(ctx, "the proxy rejected the username or password"); return; }
                        sendConnect(ctx);
                        state = State.CONNECT;
                    }
                    case CONNECT -> {
                        if (in.readableBytes() < 5) return;
                        int rep = in.getByte(in.readerIndex() + 1) & 0xFF;
                        int atyp = in.getByte(in.readerIndex() + 3) & 0xFF;
                        int len = switch (atyp) {
                            case 1 -> 4 + 4 + 2;
                            case 4 -> 4 + 16 + 2;
                            case 3 -> 4 + 1 + (in.getByte(in.readerIndex() + 4) & 0xFF) + 2;
                            default -> -1;
                        };
                        if (rep != 0) { fail(ctx, reason(rep)); return; }
                        if (len < 0) { fail(ctx, "bad answer from the proxy"); return; }
                        if (in.readableBytes() < len) return;
                        in.skipBytes(len);
                        done(ctx);
                        return;
                    }
                    default -> { return; }
                }
            }
        }

        private void sendAuth(ChannelHandlerContext ctx) {
            byte[] u = user.getBytes(StandardCharsets.UTF_8), p = pass.getBytes(StandardCharsets.UTF_8);
            ByteBuf b = ctx.alloc().buffer(3 + u.length + p.length);
            b.writeByte(1).writeByte(Math.min(255, u.length)).writeBytes(u, 0, Math.min(255, u.length))
                    .writeByte(Math.min(255, p.length)).writeBytes(p, 0, Math.min(255, p.length));
            ctx.writeAndFlush(b);
        }

        private void sendConnect(ChannelHandlerContext ctx) {
            ByteBuf b = ctx.alloc().buffer(32);
            b.writeByte(5).writeByte(1).writeByte(0);
            InetAddress a = target.getAddress();
            if (a == null) {
                byte[] host = target.getHostString().getBytes(StandardCharsets.US_ASCII);
                b.writeByte(3).writeByte(host.length).writeBytes(host);
            } else {
                byte[] ip = a.getAddress();
                b.writeByte(ip.length == 4 ? 1 : 4).writeBytes(ip);
            }
            b.writeShort(target.getPort());
            ctx.writeAndFlush(b);
        }

        private void done(ChannelHandlerContext ctx) {
            state = State.DONE;
            ByteBuf rest = in.readableBytes() > 0 ? in.retainedSlice() : null;
            in.release();
            in = null;
            for (Object[] w : pending) ctx.write(w[0], (ChannelPromise) w[1]);
            pending.clear();
            if (flushWanted) ctx.flush();
            ctx.pipeline().remove(this);
            if (rest != null) ctx.fireChannelRead(rest);
        }

        private void fail(ChannelHandlerContext ctx, String why) {
            if (state == State.DONE) return;
            state = State.DONE;
            LOG.warn("Private connection failed: {}", why);
            for (Object[] w : pending) { io.netty.util.ReferenceCountUtil.release(w[0]); ((ChannelPromise) w[1]).tryFailure(new IOException(why)); }
            pending.clear();
            if (in != null) { in.release(); in = null; }
            ctx.fireExceptionCaught(new Failure("Private connection: " + why + ". Nothing was sent to the server (kill switch).", null));
            ctx.close();
        }

        @Override
        public void write(ChannelHandlerContext ctx, Object msg, ChannelPromise promise) throws Exception {
            if (state == State.DONE) { super.write(ctx, msg, promise); return; }
            pending.add(new Object[]{msg, promise});   // Minecraft's first packets wait for the tunnel
        }

        @Override
        public void flush(ChannelHandlerContext ctx) throws Exception {
            if (state == State.DONE) super.flush(ctx); else flushWanted = true;
        }

        @Override
        public void channelInactive(ChannelHandlerContext ctx) throws Exception {
            if (state != State.DONE) fail(ctx, "the proxy closed the connection");
            super.channelInactive(ctx);
        }

        private static String reason(int rep) {
            return switch (rep) {
                case 2 -> "the proxy does not allow this connection";
                case 3 -> "the proxy's network is unreachable";
                case 4 -> "the server can't be reached through the proxy";
                case 5 -> "the server refused the connection";
                case 6 -> "the connection through the proxy timed out";
                default -> "the proxy refused (code " + rep + ")";
            };
        }
    }
}
