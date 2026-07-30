# Code Flow Analyzer - Prompt Cho Cursor

## Yêu Cầu Chính

Xây dựng một ứng dụng desktop **Code Flow Analyzer** để giúp developer hiểu luồng code, mối liên kết giữa các hàm, và cách các file gọi nhau. Ứng dụng phải **chạy offline 100%** mà không cần API hay network sau khi deploy.

## Công Năng Chính

### 1. Phân Tích Luồng Code
- **Input**: Dán link path file code (tuyệt đối hoặc tương đối) hoặc dán code trực tiếp vào textarea
- **Output**: Sơ đồ phân nhánh (tree diagram) thể hiện:
  - Từ hàm nào gọi đến hàm nào
  - Phân cấp từ trên xuống dưới (parent → child)
  - Tên hàm, số dòng, loại (function, method, class, etc.)
  - Màu sắc phân biệt loại: hàm (xanh), method (tím), class (cam), import (xám)

### 2. Phân Tích Nhiều File
- **Input**: Cho phép thêm nhiều file vào project (load từ folder hoặc dán individual file paths)
- **Output**: Sơ đồ phân nhánh kết nối giữa các file:
  - Hiểu mối liên kết File A → File B (File A import/gọi file B)
  - Đường nối qua các file với label rõ ràng
  - Dễ dàng phát hiện cyclic dependency

### 3. Offline 100%
- **Không sử dụng**: OpenAI API, Claude API, hoặc bất kỳ network service nào
- **Parser**: Dùng regex + AST parser tĩnh (parse code locally):
  - Hỗ trợ: JavaScript/TypeScript, Python, Java, C#, C++, Go
  - Trích xuất: function/method declaration, function calls, imports, class definitions
- **Storage**: Lưu project analysis vào local SQLite hoặc JSON file

### 4. Giao Diện Đơn Giản
- **Left Panel**: 
  - File Tree (danh sách file trong project)
  - Input area cho file path hoặc code
  - Button: "Load File", "Paste Code", "Analyze", "Clear All"
- **Center/Right Panel**: 
  - Sơ đồ phân nhánh interative (có thể zoom, drag, expand/collapse)
  - Highlight function khi hover
  - Hover trên nhánh hiển thị chi tiết (tên hàm, file, dòng)
- **Bottom Panel**: 
  - Thông tin file đang chọn
  - Statistics: Total functions, Total imports, Dependencies count

## Công Nghệ Stack (không hỏi lại, tự quyết định)

- **Framework**: Electron (desktop cross-platform) hoặc Tauri (lighter, faster)
- **Frontend**: React + TypeScript
- **Visualization**: D3.js hoặc Mermaid.js (cho sơ đồ phân nhánh)
- **Code Parser**: 
  - Regex + simple AST cho JS/TS (có thể dùng Babel parser)
  - Python: regex + ast module (nếu backend Python)
  - Multi-language parser library (e.g., tree-sitter nếu cần advanced)
- **Database**: SQLite3 (local, no network) hoặc JSON file storage
- **Styling**: Tailwind CSS hoặc CSS modules

## Chi Tiết Kỹ Thuật

### Phase 1: Core Parser (không hỏi lại)
1. **JavaScript/TypeScript Parser**:
   - Trích xuất: `function`, `const/let x = () => {}`, `class`, method declarations
   - Trích xuất: function calls (simple: regex tìm `functionName(`, không cần perfect)
   - Trích xuất: imports (`import ... from`, `require(...)`)
   - Output: JSON array `[{name, type, line, file, calls: [], imports: []}]`

2. **Python Parser** (nếu cần):
   - Dùng regex + Python `ast` module hoặc simple regex
   - Trích xuất: `def`, `class`, `import`, function calls

3. **Multi-file Linking**:
   - Map imports để tìm file được gọi
   - Xây dựng dependency graph (A → B → C)
   - Detect cycles

### Phase 2: Visualization (không hỏi lại)
1. **Tree Diagram Component**:
   - Hiển thị function hierarchy: root function → called functions
   - Interactive: hover highlight, click expand/collapse, zoom
   - Color code by type (function, method, class, import)

2. **File Dependency Graph**:
   - Node = file, Edge = import/call relationship
   - Layout: hierarchical (top→down) hoặc force-directed

### Phase 3: UI/UX (không hỏi lại)
1. **Main Window**:
   - Split layout: Left (file explorer + input), Center (visualization), Right (details)
   - Dark mode default (dễ nhìn code)
   - Keyboard shortcuts: Ctrl+O (load file), Ctrl+V (paste), Ctrl+A (analyze)

2. **Input Handling**:
   - File path input: tự động detect tuyệt đối/tương đối, resolve to absolute
   - Code textarea: auto-detect language (JS/TS, Python, etc.) từ file extension hoặc syntax hint
   - Batch load: drag-drop folder để load toàn bộ project

3. **Export Options** (nice-to-have):
   - Export SVG/PNG của sơ đồ
   - Export JSON analysis result

## Yêu Cầu Không Hỏi Lại (không hỏi lại)

- **Không đặt câu hỏi** về:
  - "Bạn muốn dùng framework nào?"
  - "Cần hỗ trợ ngôn ngữ nào?"
  - "Nên lưu data như thế nào?"
- **Tự quyết định** những lựa chọn kỹ thuật tốt nhất, dựa trên yêu cầu trên
- **Nếu không chắc**, chọn cách đơn giản, reliable, offline-first
- **Commit message**: Conventional Commits (feat:, fix:, refactor:)
- **Code style**: ESLint + Prettier config sẵn

## Lộ Trình Thực Hiện (không hỏi lại)

### Tuần 1:
- [ ] Setup project (Electron/Tauri + React + TypeScript)
- [ ] JS/TS parser core (extract functions, calls, imports)
- [ ] Multi-file linking engine
- [ ] SQLite local storage

### Tuần 2:
- [ ] React component cho tree visualization (D3 hoặc Mermaid)
- [ ] File explorer left panel
- [ ] Input (file path + code paste)
- [ ] Analysis & export to visualization

### Tuần 3:
- [ ] Polish UI (dark mode, responsive)
- [ ] Performance optimization (large codebase)
- [ ] Python/Java parser (nếu có thời gian)
- [ ] Testing & bug fixes

### Tuần 4:
- [ ] Build & package desktop app
- [ ] Documentation (README, user guide)
- [ ] Release v1.0.0

## Success Criteria

✓ Ứng dụng chạy offline, không cần API/network
✓ Parse JavaScript/TypeScript code chính xác ≥ 95%
✓ Sơ đồ phân nhánh thể hiện rõ luồng gọi hàm
✓ Hỗ trợ phân tích 2-3 file liên kết
✓ Giao diện dễ dùng, không phức tạp
✓ Build thành file .exe/.dmg/.AppImage có thể deploy trực tiếp

---

**Bắt đầu ngay từ việc setup project folder, cài dependencies, và code Phase 1 parser. Không cần xin phép, tự động đi!**
