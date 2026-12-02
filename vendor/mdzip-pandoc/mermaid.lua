--[[
mermaid.lua: a Pandoc Lua filter that draws Mermaid diagrams as pictures.

Each ```mermaid code block becomes a picture of the diagram, drawn by the
Mermaid CLI (mmdc, https://github.com/mermaid-js/mermaid-cli), so Word, EPUB,
OpenDocument, PowerPoint and HTML output show the diagram instead of its
source:

  pandoc -f mdz.lua --lua-filter mermaid.lua guide.mdz -o guide.docx

All of a document's diagrams are drawn in one run of mmdc, which starts a
browser to draw with. If that run fails, each diagram is drawn on its own, so
one diagram with a mistake leaves only itself as source. Without mmdc, the
blocks stay as they are. Either way Pandoc warns, with mmdc's reason.

What happened goes in the metadata field "Mermaid diagrams", which Word,
OpenDocument and PowerPoint keep as a custom document property: "2 of 3 drawn
as pictures by Mermaid CLI 11.12.0. Diagram 3 left as source: Parse error on
line 2...", or why none were. It names the command, never its folder.

mmdc draws with a browser of its own (Puppeteer's chrome-headless-shell),
which it downloads when it's installed. Where that download was blocked, as
on some company networks, the filter draws with the Chrome or Edge already
on the computer instead, and the report says so.

Pictures are PNG, drawn at twice their size so they stay sharp, and shown at
their own size. A diagram's accTitle, if it has one, is its alt text.

  MDZ_MERMAID_CLI      the command to run (default: mmdc, or mmdc.cmd on Windows)
  MDZ_MERMAID_BROWSER  a browser to draw with when mmdc's own isn't there

A program that draws diagrams itself (MDZip Studio does, with the Mermaid in
its preview) can hand the pictures over instead, and mmdc isn't run:

  MDZ_MERMAID_PICTURES     a folder with <sha1>.png for each diagram, the SHA-1
                           (hex) of its source as Pandoc reads it; <sha1>.txt
                           instead says why that one couldn't be drawn
  MDZ_MERMAID_PICTURES_BY  who drew them, for the report (default: "another program")
]]

local windows = pandoc.system.os == "mingw32"
local command = os.getenv("MDZ_MERMAID_CLI") or (windows and "mmdc.cmd" or "mmdc")
local command_name = command:match("([^/\\]+)$") or command
local SCALE = 2
local REPORT = "Mermaid diagrams"

local function warn(message)
  io.stderr:write("[mermaid.lua] " .. message .. "\n")
end

local function read_file(path)
  local file = io.open(path, "rb")
  if not file then return nil end
  local data = file:read("a")
  file:close()
  return data
end

local function write_file(path, data)
  local file = assert(io.open(path, "wb"))
  file:write(data)
  file:close()
end

-- A PNG's width in pixels, from its IHDR chunk (bytes 17-20, big-endian).
local function png_width(data)
  if not data or #data < 24 or data:sub(2, 4) ~= "PNG" then return nil end
  local a, b, c, d = data:byte(17, 20)
  return ((a * 256 + b) * 256 + c) * 256 + d
end

local function shell_quote(s)
  if windows then return '"' .. s .. '"' end
  return "'" .. s:gsub("'", "'\\''") .. "'"
end

-- Runs mmdc with `args` through the shell, its output (both streams) to a
-- file, so a failure can say why. Returns ok, output.
local function run(dir, args)
  local log = pandoc.path.join({ dir, "mmdc.log" })
  local parts = { shell_quote(command) }
  for _, arg in ipairs(args) do parts[#parts + 1] = shell_quote(arg) end
  local line = table.concat(parts, " ") .. " > " .. shell_quote(log) .. " 2>&1"
  -- cmd.exe takes off one pair of outer quotes.
  if windows then line = '"' .. line .. '"' end
  local ok = os.execute(line)
  return ok == true, read_file(log) or ""
end

-- A user's folder as "~", so a report in a shared file doesn't name them.
local function without_home(text)
  for _, name in ipairs({ "USERPROFILE", "HOME" }) do
    local home = os.getenv(name)
    if home and #home > 3 then
      text = text:gsub(home:gsub("%p", "%%%0"), "~")
    end
  end
  return (text:gsub("%a:[\\/][Uu]sers[\\/][^\\/%s]+", "~"):gsub("/Users/[^/%s]+", "~"):gsub("/home/[^/%s]+", "~"))
end

-- mmdc's reason, from its output: its own message, not the JavaScript stack
-- or the paths in it.
local function reason(output)
  local lines = {}
  for line in output:gmatch("[^\r\n]+") do
    local text = line:gsub("^%s+", ""):gsub("%s+$", "")
    local skip = text == "" or text:match("^at%s") or text:match("%((%a+://[^)]*)%)$")
      or text:match("^Generating ") or text:match("^%-+%^$")
    if not skip then lines[#lines + 1] = text end
    if #lines == 4 then break end
  end
  local message = table.concat(lines, " "):gsub(command:gsub("%p", "%%%0"), command_name)
  message = without_home(message)
  if #message > 300 then message = message:sub(1, 297) .. "..." end
  return message ~= "" and message or "no reason given"
end

-- The shell couldn't find the command (Windows, then sh and bash).
local function cannot_run(output)
  return output:match("is not recognized as an internal or external command")
    or output:match(": not found") or output:match("command not found") or output:match(": No such file or directory")
end

-- mmdc couldn't start its own browser.
local function browser_missing(output)
  local text = output:lower()
  return text:match("could not find chrome") or text:match("browser was not found")
    or text:match("could not find expected browser")
end

-- The browser started but never answered mmdc: on managed computers, a
-- policy (RemoteDebuggingAllowed) can stop programs from driving it.
local function timed_out(output)
  return output:match("TimeoutError") or output:match("Timed out after")
end

local function exists(file)
  local handle = io.open(file, "rb")
  if handle then handle:close() end
  return handle ~= nil
end

-- A Chrome or Edge on this computer: its path and name, or nil.
local function installed_browser()
  local chosen = os.getenv("MDZ_MERMAID_BROWSER")
  if chosen and chosen ~= "" then return chosen, chosen:match("([^/\\]+)$") end
  local candidates
  if windows then
    candidates = {}
    for _, root in ipairs({ os.getenv("ProgramFiles"), os.getenv("ProgramFiles(x86)"), os.getenv("LOCALAPPDATA") }) do
      if root then
        candidates[#candidates + 1] = { root .. "\\Google\\Chrome\\Application\\chrome.exe", "Google Chrome" }
        candidates[#candidates + 1] = { root .. "\\Microsoft\\Edge\\Application\\msedge.exe", "Microsoft Edge" }
      end
    end
  elseif pandoc.system.os == "darwin" then
    candidates = {
      { "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "Google Chrome" },
      { "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Microsoft Edge" },
      { "/Applications/Chromium.app/Contents/MacOS/Chromium", "Chromium" },
    }
  else
    candidates = {
      { "/usr/bin/google-chrome", "Google Chrome" },
      { "/usr/bin/google-chrome-stable", "Google Chrome" },
      { "/usr/bin/chromium", "Chromium" },
      { "/usr/bin/chromium-browser", "Chromium" },
      { "/usr/bin/microsoft-edge", "Microsoft Edge" },
    }
  end
  for _, candidate in ipairs(candidates) do
    if exists(candidate[1]) then return candidate[1], candidate[2] end
  end
  return nil
end

-- A Puppeteer config for mmdc's -p: draw with `browser`. A full browser
-- needs Puppeteer's "new" headless mode, not mmdc's default "shell".
local function browser_config(dir, browser)
  local config = pandoc.path.join({ dir, "puppeteer.json" })
  local escaped = browser:gsub("\\", "\\\\"):gsub('"', '\\"')
  write_file(config, '{"executablePath":"' .. escaped .. '","headless":true}')
  return config
end

-- Draws `sources` in `dir`. Returns the PNG data (nil where one couldn't be
-- drawn), why each that couldn't wasn't, why none could be (if so), and the
-- installed browser used instead of mmdc's own (if one was).
local function draw(sources, dir)
  local pictures, reasons = {}, {}
  local browser_name
  -- All at once: mmdc draws every diagram in a Markdown file, as out-1.png, out-2.png...
  local parts = {}
  for _, source in ipairs(sources) do
    parts[#parts + 1] = "```mermaid\n" .. source .. "\n```\n"
  end
  local input = pandoc.path.join({ dir, "diagrams.md" })
  write_file(input, table.concat(parts, "\n"))
  local base = { "-e", "png", "-b", "white", "-s", tostring(SCALE) }
  local function batch()
    return run(dir, { "-i", input, "-o", pandoc.path.join({ dir, "out.md" }), table.unpack(base) })
  end
  local ok, output = batch()
  if not ok and browser_missing(output) then
    local browser, name = installed_browser()
    if not browser then
      return pictures, reasons, "the Mermaid CLI's browser isn't installed, and there's no Chrome or Edge to use instead: " .. reason(output), nil
    end
    browser_name = name
    base[#base + 1] = "-p"
    base[#base + 1] = browser_config(dir, browser)
    ok, output = batch()
  end
  if ok then
    for i = 1, #sources do
      pictures[i] = read_file(pandoc.path.join({ dir, "out-" .. i .. ".png" }))
      if not pictures[i] then reasons[i] = "mmdc wrote no picture" end
    end
    return pictures, reasons, nil, browser_name
  end
  if cannot_run(output) then
    return pictures, reasons, "can't run " .. command_name .. " (the Mermaid CLI): " .. reason(output), nil
  end
  -- Every diagram would wait just as long: say why once.
  if timed_out(output) then
    return pictures, reasons, (browser_name or "the browser") .. " started but didn't answer the Mermaid CLI in time."
      .. " On a managed computer, a policy (RemoteDebuggingAllowed) may stop programs from driving the browser: "
      .. reason(output), browser_name
  end
  -- One at a time, so one bad diagram doesn't lose the others.
  for i, source in ipairs(sources) do
    local one = pandoc.path.join({ dir, "one-" .. i .. ".mmd" })
    local png = pandoc.path.join({ dir, "one-" .. i .. ".png" })
    write_file(one, source)
    local drew, why = run(dir, { "-i", one, "-o", png, table.unpack(base) })
    pictures[i] = drew and read_file(png) or nil
    if not pictures[i] then reasons[i] = drew and "mmdc wrote no picture" or reason(why) end
  end
  return pictures, reasons, nil, browser_name
end

local function cli_version(dir)
  local ok, output = run(dir, { "--version" })
  return ok and output:match("(%d+%.%d+[%w%.%-]*)") or nil
end

local function is_mermaid(block)
  return block.t == "CodeBlock" and block.classes:includes("mermaid")
end

function Pandoc(doc)
  local sources = {}
  doc:walk({
    CodeBlock = function(block)
      if is_mermaid(block) then sources[#sources + 1] = block.text end
    end,
  })
  if #sources == 0 then return nil end

  local pictures, reasons, failure, version, browser
  local given = os.getenv("MDZ_MERMAID_PICTURES")
  local by
  if given and given ~= "" then
    pictures, reasons = {}, {}
    for i, source in ipairs(sources) do
      local hash = pandoc.sha1(source)
      pictures[i] = read_file(pandoc.path.join({ given, hash .. ".png" }))
      if not pictures[i] then
        local why = read_file(pandoc.path.join({ given, hash .. ".txt" }))
        reasons[i] = without_home(why and why:gsub("%s+$", "") or "no picture was given for it")
      end
    end
    local who = os.getenv("MDZ_MERMAID_PICTURES_BY")
    by = (who and who ~= "") and who or "another program"
  else
    pandoc.system.with_temporary_directory("mdz-mermaid", function(dir)
      pictures, reasons, failure, browser = draw(sources, dir)
      if not failure then version = cli_version(dir) end
    end)
    by = version and ("Mermaid CLI " .. version) or command_name
    if browser then by = by .. " with " .. browser .. " (the Mermaid CLI's own browser isn't installed)" end
  end

  local drawn = 0
  for i = 1, #sources do
    if pictures[i] then drawn = drawn + 1 end
  end
  local report
  if failure then
    report = "None of " .. #sources .. " drawn: " .. failure:gsub("%.$", "") .. "."
    warn("diagrams left as source: " .. failure)
  else
    report = (drawn == 0 and ("None of " .. #sources) or (drawn .. " of " .. #sources))
      .. " drawn as pictures by " .. by .. "."
    for i = 1, #sources do
      if reasons[i] then
        report = report .. " Diagram " .. i .. " left as source: " .. reasons[i]
        warn("diagram " .. i .. " left as source: " .. reasons[i])
      end
    end
  end
  doc.meta[REPORT] = report

  local index = 0
  return doc:walk({
    CodeBlock = function(block)
      if not is_mermaid(block) then return nil end
      index = index + 1
      local data = pictures[index]
      if not data then return nil end
      local name = "mermaid/" .. pandoc.sha1(block.text) .. ".png"
      pandoc.mediabag.insert(name, "image/png", data)
      local attributes = {}
      local width = png_width(data)
      if width then attributes.width = tostring(math.floor(width / SCALE)) .. "px" end
      local title = block.text:match("accTitle%s*:%s*([^\n]+)")
      local alt = title and title:gsub("%s+$", "") or "Mermaid diagram"
      return pandoc.Para({ pandoc.Image({ pandoc.Str(alt) }, name, "", pandoc.Attr("", {}, attributes)) })
    end,
  })
end
