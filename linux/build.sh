#!/usr/bin/env bash
# Builds an i386 bzImage with an embedded Alpine initramfs. Runs in GitHub Actions only.
# Every input is pinned and checksum-verified.
set -euo pipefail
KVER=6.6.163
KSHA=08ca57ee614714958ffc6aa6451e34fb96fc398001e7e16ff7fc6dbfccb94688
AVER=3.25.0
ASHA=61ac1cc5ade20a8ffdfd7d021924448b9967498e00e1912eed1106ed8aeaa030
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:?usage: build.sh OUTDIR}
W=$(mktemp -d)
mkdir -p "$OUT"

cd "$W"
curl -fsSLo linux.tar.xz "https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-$KVER.tar.xz"
echo "$KSHA  linux.tar.xz" | sha256sum -c -
curl -fsSLo alpine.tar.gz "https://dl-cdn.alpinelinux.org/alpine/v${AVER%.*}/releases/x86/alpine-minirootfs-$AVER-x86.tar.gz"
echo "$ASHA  alpine.tar.gz" | sha256sum -c -

# --- rootfs (owned by root, packed as newc cpio) ---
mkdir rootfs
sudo tar -xzf alpine.tar.gz -C rootfs
sudo install -m 0755 "$HERE/init" rootfs/init
sudo mknod -m 600 rootfs/dev/console c 5 1 || true
sudo mknod -m 666 rootfs/dev/null c 1 3 || true
echo 'pwalinux' | sudo tee rootfs/etc/hostname >/dev/null
printf 'Alpine Linux in your browser (v86, i386). Tools: busybox, apk.\n\n' | sudo tee rootfs/etc/motd >/dev/null
(cd rootfs && sudo find . -print0 | sudo cpio --null -o -H newc --quiet) > rootfs.cpio
ls -l rootfs.cpio

# --- kernel ---
tar -xJf linux.tar.xz
cd "linux-$KVER"
make ARCH=i386 tinyconfig >/dev/null
C=scripts/config
for o in PRINTK EARLY_PRINTK TTY SERIAL_8250 SERIAL_8250_CONSOLE UNIX98_PTYS \
         BINFMT_ELF BINFMT_SCRIPT PROC_FS PROC_SYSCTL SYSFS DEVTMPFS TMPFS SHMEM \
         FUTEX EPOLL SIGNALFD TIMERFD EVENTFD AIO POSIX_TIMERS MULTIUSER FILE_LOCKING \
         SYSVIPC INOTIFY_USER FHANDLE ADVISE_SYSCALLS NET UNIX INET BLK_DEV_INITRD DEVTMPFS_MOUNT \
         RTC_CLASS RTC_DRV_CMOS RTC_HCTOSYS HZ_100 \
         PCI PCI_GOANY NETDEVICES ETHERNET NET_VENDOR_8390 NE2K_PCI PACKET IP_MULTICAST IP_PNP IP_PNP_DHCP \
         NO_HZ_IDLE HIGH_RES_TIMERS NOHIGHMEM KERNEL_GZIP INITRAMFS_COMPRESSION_NONE; do
  $C --enable "$o"
done
$C --disable KERNEL_XZ --disable INITRAMFS_COMPRESSION_GZIP --disable VT --disable SMP --disable HZ_250 --disable HZ_1000
$C --set-str INITRAMFS_SOURCE "$W/rootfs.cpio"
$C --set-str DEFAULT_HOSTNAME pwalinux
make ARCH=i386 olddefconfig >/dev/null
for o in PRINTK SERIAL_8250_CONSOLE BINFMT_ELF DEVTMPFS TMPFS FUTEX BLK_DEV_INITRD UNIX98_PTYS KERNEL_GZIP \
         PCI NET INET UNIX PACKET NE2K_PCI; do
  grep -q "^CONFIG_$o=y" .config || { echo "missing CONFIG_$o"; exit 1; }
done
make ARCH=i386 -j"$(nproc)" bzImage >/dev/null
cp arch/x86/boot/bzImage "$OUT/bzImage"
cp .config "$OUT/kernel.config"
echo "kernel $KVER + alpine-minirootfs $AVER (x86), NIC ne2k-pci" > "$OUT/BUILDINFO"
ls -l "$OUT"
