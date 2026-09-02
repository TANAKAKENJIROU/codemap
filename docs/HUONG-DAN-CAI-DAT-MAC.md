# Huong dan cai dat CodeMap tren macOS

**Nha phat hanh:** NGUYEN TRAN HOANG  
**Phien ban:** xem ten file trong thu muc `release/` (vi du `CodeMap.3.2.75-mac.dmg`)

CodeMap chay **100% offline**, khong can mang sau kai cai dat.

---

## 1. Chon file cai dat

Trong thu muc `release/`, lay mot trong hai file (cung phien ban):

| File | Cach dung |
|------|-----------|
| `CodeMap.<version>-mac.dmg` | Keo tha vao **Applications** (khuyen nghi) |
| `CodeMap.<version>-mac.zip` | Giai nen, keo `CodeMap.app` vao **Applications** |

---

## 2. Lan dau mo ung dung (macOS moi: Sonoma, Sequoia, Apple Silicon)

Apple co the chan ung dung chua ky chinh thuc. Lam **mot** trong cac cach sau:

### Cach A - Chuot phai (de nhat)

1. Mo **Finder** > **Applications**
2. **Chuot phai** (hoac Control+click) vao **CodeMap**
3. Chon **Open** / **Mo**
4. Trong hop thoai, bam **Open** lan nua

### Cach B - Terminal (go bo quarantine)

Mo **Terminal** va chay:

```bash
xattr -cr /Applications/CodeMap.app
open /Applications/CodeMap.app
```

Neu ban giai nen zip o vi tri khac, thay duong dan:

```bash
xattr -cr ~/Downloads/CodeMap.app
open ~/Downloads/CodeMap.app
```

### Cach C - Ky ad-hoc (may Intel / Apple Silicon)

Neu van bi chan, ky tam tren may:

```bash
sudo xattr -cr /Applications/CodeMap.app
sudo codesign --force --deep -s - /Applications/CodeMap.app
open /Applications/CodeMap.app
```

---

## 3. Khoi chay bang Terminal (luon dung duoc)

Sau khi da copy vao Applications:

```bash
/Applications/CodeMap.app/Contents/MacOS/CodeMap
```

Hoac:

```bash
open -a CodeMap
```

Mo thu muc du an tu dong:

```bash
open -a CodeMap /duong/dan/toi/du-an
```

---

## 4. Ghi chu bao mat macOS

- Trong **System Settings** > **Privacy & Security**, neu co thong bao ve CodeMap, chon **Open Anyway**.
- Khong can `sudo spctl --master-disable` (tat Gatekeeper toan he thong).
- File `.dmg` / `.zip` trong `release/` la ban phat hanh chinh thuc tu NGUYEN TRAN HOANG.

---

## 5. Go cai dat

```bash
rm -rf /Applications/CodeMap.app
```

Du lieu workspace (neu co) nam trong thu muc du an hoac file session cua ban, khong nam trong Application Support mac dinh.

---

## 6. Windows

Xem file cai dat: `CodeMap.<version>.exe` (portable) hoac `CodeMap.Setup.<version>.exe` (installer).

## 7. Build ban Mac (danh cho nguoi phat hanh)

Tren may macOS, tu thu muc du an:

```bash
npm run dist:mac
```

Ket qua: `release/CodeMap.<version>-mac.dmg` va `release/CodeMap.<version>-mac.zip`.
