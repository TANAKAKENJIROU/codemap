# CodeMap - Prompt Cho Cursor

## Yêu Cầu Chính

Xây dựng một ứng dụng desktop **CodeMap** để giúp developer hiểu luồng code, mối liên kết giữa các hàm, và cách các file gọi nhau. Ứng dụng phải **chạy offline 100%** mà không cần API hay network sau khi deploy.

**Tên ứng dụng**: CodeMap (hiển thị trên title bar, taskbar, installer)
**Loại**: Desktop application (không phải web/dashboard)
**Icon**: Tạo icon riêng thể hiện concept "map" + "code" (VD: chữ C với đường lines phân nhánh, hoặc icon bản đồ với nút code)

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

## Icon & Branding

### CodeMap Icon Design
Tạo icon PNG 512x512 (SVG để scale) thể hiện:
- **Concept**: Chữ "C" (represent "Code") kết hợp với symbol "map" (đường lines phân nhánh)
- **Style**: Modern, minimalist, dễ nhận diện ở cả size lớn và nhỏ
- **Color**: Gradient từ xanh dương (#2563EB) → xanh lục (#10B981), white lines
- **Details**:
  * Chữ "C" ở left
  * Đường lines phân nhánh (node-link diagram style) ở right
  * Có 3-4 nodes nhỏ kết nối (thể hiện dependencies)
  * Có thể thêm "M" hoặc map marker symbol để làm rõ "Map"

**File locations**:
- `public/icon.png` (512x512, app window icon)
- `public/icon-16x16.png` (taskbar icon)
- `build/icon.icns` (macOS)
- `build/icon.ico` (Windows)
- `assets/logo.svg` (splash screen, about dialog)

### App Metadata (package.json)
```json
{
  "name": "codemap",
  "productName": "CodeMap",
  "version": "1.0.0",
  "description": "Visualize code flow and dependencies in seconds",
  "author": "Your Name"
}
```

## Chi Tiết Kỹ Thuật

### Phase 1: Core Parser (không hỏi lại)
1. **JavaScript/TypeScript Parser**:
   - Trích xuất: `function`, `const/let x = () => {}`, `class`, method declarations
   - Trích xuất: function calls (simple: regex tìm `functionName(`, không cần perfect)
   - Trích xuất: imports (`import ... from`, `require(...)`)
   - Trích xuất: comments (// hoặc /* */) và hiển thị cùng function
   - Output: JSON array `[{name, type, line, file, calls: [], imports: [], comment: "..."}]`

2. **C# & ASP.NET Parser** (ưu tiên chính):
   - Hỗ trợ: `.cs` files (C# pure), `.aspx` files (ASP.NET Web Forms), `.aspx.cs` (code-behind)
   - Trích xuất từ C# (.cs):
     * Method declarations: `public/private/protected [async] [returnType] MethodName(...)`
     * Class/Interface/Struct declarations: `public class ClassName`, `interface IName`
     * Namespace: `namespace Company.Project`
     * Method calls: `this.Method()`, `ClassName.StaticMethod()`, `variable.Method()`, `new ClassName()`
     * `using` statements (imports/dependencies)
     * Comments: `//`, `/* */`, `/// XML docs` - extract fully
     * Properties: `public Type Property { get; set; }`
     * Event handlers: `public void Button_Click(object sender, EventArgs e)`
   - Trích xuất từ .aspx (HTML + markup):
     * `<%@ Page %>` directive (language, CodeBehind)
     * Code-behind reference: `CodeBehind="ProductList.aspx.cs"` → map to actual file
     * Server controls + events: `<asp:Button ID="btnSubmit" OnClick="SubmitButton_Click" />` → link to handler
     * DataBind calls: `<%# Eval("ColumnName") %>` → find related code-behind methods
     * Script blocks: `<script runat="server">...` (extract methods)
     * Hidden event handlers: `<asp:HiddenField ID="hf" />` + JavaScript → include in analysis
   - Output: JSON array `[{name, type, line, file, calls: [], imports: [], comment: "...", codeType: "csharp|aspx|cshtml"}]`
   - **Key regex patterns** (provide as helper):
     * Method: `(public|private|protected|internal)?\s*(async)?\s*(\w+)\s+(\w+)\s*\(`
     * Class: `(public|private)?\s*class\s+(\w+)(\s*:\s*(.+))?`
     * Using: `using\s+([^;]+);`
     * OnClick: `OnClick\s*=\s*["\']([^\'"]+)["\']`

3. **Python Parser** (nếu cần):
   - Dùng regex + Python `ast` module hoặc simple regex
   - Trích xuất: `def`, `class`, `import`, function calls, comments (`#` và docstrings)

4. **Multi-file Linking**:
   - Map imports (`using`, `require`, `import`) để tìm file được gọi
   - Map ASP.NET controls (`OnClick="Handler"`) → tìm handler trong .aspx.cs
   - Xây dựng dependency graph (A → B → C)
   - Detect cycles
   - Cross-language linking (VD: .aspx gọi .aspx.cs)

### Phase 2: Visualization (không hỏi lại)
1. **Tree Diagram Component**:
   - Hiển thị function hierarchy: root function → called functions
   - Interactive: hover highlight, click expand/collapse, zoom
   - Color code by type (function, method, class, import)
   - **Hiển thị comments**: 
     * Khi hover vào node (function/method), hiển thị tooltip với comment (max 150 ký tự)
     * Cho phép click node để mở panel chi tiết bên phải (full comment + code preview)
     * Nếu không có comment, hiển thị "No documentation"

2. **File Dependency Graph**:
   - Node = file, Edge = import/call relationship
   - Layout: hierarchical (top→down) hoặc force-directed
   - Label trên edge thể hiện method/event được gọi (VD: `.aspx` → `.aspx.cs`: "OnClick" event)

3. **Comment Display Panel** (right side khi click node):
   - Hiển thị full comment/docstring
   - Code preview: 5-10 dòng xung quanh function declaration
   - Line number reference
   - File path

### Phase 3: UI/UX (không hỏi lại)
1. **Main Window** (Desktop App - không web):
   - Window title: "CodeMap" (app name hiển thị rõ)
   - Split layout: Left (file explorer + input), Center (visualization), Right (details + comments)
   - Dark mode default (dễ nhìn code, mắt thoải mái)
   - Taskbar: show "CodeMap" icon + app name
   - Tray icon: minimize to system tray
   - Keyboard shortcuts: Ctrl+O (load file), Ctrl+V (paste), Ctrl+A (analyze), Ctrl+E (export), Ctrl+Q (quit)
   - Menu bar (File, Edit, View, Help)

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

✓ Ứng dụng desktop (Electron/Tauri) chạy offline 100%, không cần API/network
✓ Parse JavaScript/TypeScript code chính xác ≥ 95%
✓ Parse C# & ASP.NET (.cs, .aspx, .aspx.cs) chính xác ≥ 90%
✓ Hiển thị comments/docstrings ngay trên node khi hover (tooltip) và click (detail panel)
✓ Sơ đồ phân nhánh thể hiện rõ luồng gọi hàm & cross-file linking
✓ Hỗ trợ phân tích 5+ file liên kết đồng thời
✓ Giao diện dễ dùng, dark mode, responsive
✓ Icon riêng (CodeMap branding) hiển thị trên window, taskbar, installer
✓ Build thành file .exe (Windows), .dmg (macOS), .AppImage (Linux) có thể deploy trực tiếp
✓ Menu bar + keyboard shortcuts (Ctrl+O, Ctrl+V, Ctrl+A, Ctrl+E, Ctrl+Q)

---

**Bắt đầu ngay từ việc setup project folder, cài dependencies, và code Phase 1 parser. Không cần xin phép, tự động đi!**
