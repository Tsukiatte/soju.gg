--!nocheck
--[[
	Vancouver Sim -> Roblox: PlaceAssets

	Puts every mesh of a Vancouver Sim export (preset "roblox") where it belongs in the place.
	The 3D Importer brings the meshes in; this script then, for every MeshPart it finds by NAME:
	  * moves it to the position stored in the export manifest and anchors it,
	  * corrects its size if the file was imported with the wrong scale unit,
	  * sets CollisionFidelity / DoubleSided / CanCollide,
	  * sorts it into Folders:  Workspace.VancouverSim.{Buildings, Roads, Rail, Terrain, Props, Water, Landmarks, Cars, Trees},
	  * clones one template per tree / prop type to every instance position (models/trees.glb, models/props.glb).

	It never uploads, deletes or publishes anything. It can be run again at any time (after importing
	more files): meshes are simply put in place again, instance clones are rebuilt.

	HOW TO RUN (Studio, edit mode)
	  A. Drag roblox/VanSimKit.rbxmx from the export folder into ServerStorage, then paste into the
	     command bar (View > Command Bar):
	         require(game.ServerStorage.VanSimKit.PlaceAssets).run()
	  B. Or: paste this whole file into the command bar. It then looks for the manifest in
	     ServerStorage / ReplicatedStorage / Workspace: a Folder "VanSimKit" (ModuleScripts Manifest_01..),
	     or a ModuleScript / StringValue named "VanSimManifest" holding roblox/manifest_roblox.json.

	OPTIONS  run({ ... })
	  manifest      Instance | JSON string | table   where the manifest is (default: search, see above)
	  source        Instance to search for imported MeshParts        (default: Workspace)
	  rootName      name of the top Folder                            (default: "VancouverSim")
	  layers        { buildings = true, roads = true, ... }           only these layers (default: all)
	  fixScale      correct MeshPart.Size from the manifest           (default: true)
	  instances     clone trees / props                               (default: true)
	  maxInstances  upper bound of clones per layer                   (default: 20000)
	  treeCollision trees block the player                            (default: false)
	  dryRun        only report what is found / missing               (default: false)

	Setting CollisionFidelity needs the command bar or a plugin (it is not writable from game scripts);
	every such write is wrapped in pcall and counted in the report.
]]

local HttpService = game:GetService("HttpService")
local ServerStorage = game:GetService("ServerStorage")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

local KIT_NAME = "VanSimKit"
local MANIFEST_NAME = "VanSimManifest"
local TEMPLATE_FOLDER = "VancouverSimTemplates"
local SIZE_TOLERANCE = 0.03 -- relative size difference accepted before a mesh counts as wrongly scaled
local MIN_AXIS = 0.05 -- studs; thinner axes (flat planes) are not compared
local YIELD_EVERY = 400

local FOLDER_OF = {
	buildings = "Buildings", roads = "Roads", rail = "Rail", terrainmesh = "Terrain", props = "Props",
	water = "Water", landmarks = "Landmarks", cars = "Cars", trees = "Trees",
}

local PlaceAssets = {}

-- ------------------------------------------------------------------------------------- manifest
local function manifestFromKit(kit)
	local parts = {}
	for _, child in ipairs(kit:GetChildren()) do
		if child:IsA("ModuleScript") and string.match(child.Name, "^Manifest_%d+$") then
			table.insert(parts, child)
		end
	end
	if #parts == 0 then
		return nil
	end
	table.sort(parts, function(a, b)
		return a.Name < b.Name
	end)
	local text = {}
	for i, module in ipairs(parts) do
		text[i] = require(module)
	end
	return HttpService:JSONDecode(table.concat(text))
end

local function manifestFrom(source)
	if typeof(source) == "table" then
		return source
	elseif typeof(source) == "string" then
		return HttpService:JSONDecode(source)
	elseif typeof(source) == "Instance" then
		if source:IsA("StringValue") then
			return HttpService:JSONDecode(source.Value)
		elseif source:IsA("ModuleScript") then
			local value = require(source)
			return typeof(value) == "string" and HttpService:JSONDecode(value) or value
		end
		return manifestFromKit(source)
	end
	return nil
end

local function findManifest(explicit)
	if explicit ~= nil then
		return manifestFrom(explicit)
	end
	if typeof(script) == "Instance" and script.Parent then
		local m = manifestFromKit(script.Parent)
		if m then
			return m
		end
	end
	for _, container in ipairs({ ServerStorage, game:GetService("ReplicatedStorage"), workspace }) do
		local kit = container:FindFirstChild(KIT_NAME, true)
		if kit then
			local m = manifestFromKit(kit)
			if m then
				return m
			end
		end
		local single = container:FindFirstChild(MANIFEST_NAME, true)
		if single then
			return manifestFrom(single)
		end
	end
	return nil
end

-- -------------------------------------------------------------------------------------- helpers
local function getFolder(parent, name)
	local folder = parent:FindFirstChild(name)
	if not folder then
		folder = Instance.new("Folder")
		folder.Name = name
		folder.Parent = parent
	end
	return folder
end

local function indexMeshParts(roots)
	local byName, duplicates = {}, 0
	for _, root in ipairs(roots) do
		for _, inst in ipairs(root:GetDescendants()) do
			if inst:IsA("MeshPart") then
				if byName[inst.Name] == nil then
					byName[inst.Name] = inst
				else
					duplicates += 1
				end
			end
		end
	end
	return byName, duplicates
end

-- Returns "ok", "fixed", "rotated" (sizes do not match on a uniform scale: wrong up axis?) for one part.
local function checkSize(part, sx, sy, sz, fix)
	local want = { sx, sy, sz }
	local have = { part.Size.X, part.Size.Y, part.Size.Z }
	local ratio, uniform, off = nil, true, false
	for axis = 1, 3 do
		if want[axis] > MIN_AXIS and have[axis] > MIN_AXIS then
			local r = have[axis] / want[axis]
			if math.abs(r - 1) > SIZE_TOLERANCE then
				off = true
			end
			if ratio == nil then
				ratio = r
			elseif math.abs(r / ratio - 1) > SIZE_TOLERANCE then
				uniform = false
			end
		end
	end
	if not off then
		return "ok", ratio or 1
	end
	if not uniform then
		return "rotated", ratio
	end
	if fix then
		part.Size = Vector3.new(math.max(want[1], 0.001), math.max(want[2], 0.001), math.max(want[3], 0.001))
		return "fixed", ratio
	end
	return "scaled", ratio
end

local function setFidelity(part, name, stats)
	local item = Enum.CollisionFidelity[name]
	if part.CollisionFidelity == item then
		return
	end
	local ok = pcall(function()
		part.CollisionFidelity = item
	end)
	if not ok then
		stats.fidelityFailed += 1
	end
end

-- ------------------------------------------------------------------------------------------ run
function PlaceAssets.run(options)
	options = options or {}
	local manifest = findManifest(options.manifest)
	if not manifest then
		error("PlaceAssets: manifest not found. Drag roblox/VanSimKit.rbxmx into ServerStorage first (see the header of this script).", 2)
	end
	local fixScale = options.fixScale ~= false
	local dryRun = options.dryRun == true
	local wantLayer = options.layers
	local root = getFolder(workspace, options.rootName or "VancouverSim")
	local templateStore = getFolder(ServerStorage, TEMPLATE_FOLDER)
	local byName, duplicates = indexMeshParts({ options.source or workspace, templateStore })

	local stats = {
		placed = 0, missing = 0, fixedScale = 0, wrongScale = 0, rotated = 0, fidelityFailed = 0,
		instances = 0, templatesMissing = 0, duplicates = duplicates, missingNames = {},
	}
	local layers, collisions = manifest.layers, manifest.collisions
	local importRatio = nil

	-- world meshes: { name, layerIndex, x, y, z, collisionIndex, flags, sizeX, sizeY, sizeZ }
	for n, rec in ipairs(manifest.meshes) do
		local layer = layers[rec[2]]
		if wantLayer == nil or wantLayer[layer] then
			local part = byName[rec[1]]
			if not part then
				stats.missing += 1
				if #stats.missingNames < 12 then
					table.insert(stats.missingNames, rec[1])
				end
			elseif not dryRun then
				local state, ratio = checkSize(part, rec[8], rec[9], rec[10], fixScale)
				if state == "fixed" then
					stats.fixedScale += 1
					importRatio = ratio
				elseif state == "scaled" then
					stats.wrongScale += 1
					importRatio = ratio
				elseif state == "rotated" then
					stats.rotated += 1
				end
				part.Anchored = true
				part.CFrame = CFrame.new(rec[3], rec[4], rec[5])
				setFidelity(part, collisions[rec[6]], stats)
				local flags = rec[7]
				if flags % 2 == 1 then
					pcall(function()
						part.DoubleSided = true
					end)
				end
				if math.floor(flags / 2) % 2 == 1 then
					part.CanCollide = false
					part.CastShadow = false
				end
				part.Parent = getFolder(root, FOLDER_OF[layer] or layer)
				stats.placed += 1
			else
				stats.placed += 1
			end
		end
		if n % YIELD_EVERY == 0 then
			task.wait()
		end
	end

	-- instanced models: one template per type, cloned to every position
	if options.instances ~= false and manifest.instances then
		local limit = options.maxInstances or 20000
		for layer, set in pairs(manifest.instances) do
			if wantLayer == nil or wantLayer[layer] then
				local folder = getFolder(root, FOLDER_OF[layer] or layer)
				local templates = {}
				for i, t in ipairs(set.templates) do
					local part = byName[t.name]
					if part then
						if not dryRun then
							local state = checkSize(part, t.size[1], t.size[2], t.size[3], fixScale)
							if state == "fixed" then
								stats.fixedScale += 1
							end
							part.Anchored = true
							setFidelity(part, t.collision or "Box", stats)
							if t.doubleSided then
								pcall(function()
									part.DoubleSided = true
								end)
							end
							local collide = t.canCollide ~= false
							if layer == "trees" and options.treeCollision ~= nil then
								collide = options.treeCollision
							end
							part.CanCollide = collide
							part.Parent = templateStore
						end
						templates[i] = part
					else
						stats.templatesMissing += 1
						if #stats.missingNames < 12 then
							table.insert(stats.missingNames, t.name)
						end
					end
				end
				if not dryRun then
					local old = folder:FindFirstChild("Instances")
					if old then
						old:Destroy()
					end
					local holder = Instance.new("Folder")
					holder.Name = "Instances"
					-- { templateIndex, x, y, z, yawDegrees, scaleX, scaleY, scaleZ }
					for n, rec in ipairs(set.items) do
						if n > limit then
							break
						end
						local template, info = templates[rec[1]], set.templates[rec[1]]
						if template then
							local sx, sy, sz = rec[6], rec[7], rec[8]
							local clone = template:Clone()
							local size = template.Size
							clone.Size = Vector3.new(size.X * sx, size.Y * sy, size.Z * sz)
							-- compass yaw (clockwise from north = -Z) is a rotation of -yaw about +Y
							clone.CFrame = CFrame.new(rec[2], rec[3], rec[4])
								* CFrame.Angles(0, -math.rad(rec[5]), 0)
								* CFrame.new(info.pivot[1] * sx, info.pivot[2] * sy, info.pivot[3] * sz)
							clone.Parent = holder
							stats.instances += 1
						end
						if n % YIELD_EVERY == 0 then
							task.wait()
						end
					end
					holder.Parent = folder
				end
			end
		end
	end

	if not dryRun then
		pcall(function()
			ChangeHistoryService:SetWaypoint("Vancouver Sim: place assets")
		end)
	end

	print(string.format("[VanSim] %d of %d meshes placed, %d not imported yet, %d instances cloned.",
		stats.placed, #manifest.meshes, stats.missing, stats.instances))
	if stats.fixedScale > 0 or stats.wrongScale > 0 then
		warn(string.format("[VanSim] %d meshes were imported at %.3fx the expected size (%s). Import with Scale Unit = Stud to avoid this.",
			stats.fixedScale + stats.wrongScale, importRatio or 0, fixScale and "corrected" or "NOT corrected, fixScale is off"))
	end
	if stats.rotated > 0 then
		warn(string.format("[VanSim] %d meshes have a different shape than exported (rotated on import?). Check the importer's World Up / World Forward settings (file default: Y up).", stats.rotated))
	end
	if stats.fidelityFailed > 0 then
		warn(string.format("[VanSim] CollisionFidelity could not be set on %d parts: run this from the command bar, not from a game script.", stats.fidelityFailed))
	end
	if stats.duplicates > 0 then
		warn(string.format("[VanSim] %d MeshParts share a name with another one (a file imported twice?). The first one found was used.", stats.duplicates))
	end
	if #stats.missingNames > 0 then
		print("[VanSim] not found (first few): " .. table.concat(stats.missingNames, ", "))
	end
	if manifest.terrain then
		local t = manifest.terrain
		print(string.format("[VanSim] Terrain Editor > Import: Position %s   Size %s   (heightmap %s)",
			table.concat(t.position, ", "), table.concat(t.size, ", "), tostring(t.heightmap)))
	end
	return stats
end

if typeof(script) == "Instance" and script:IsA("ModuleScript") then
	return PlaceAssets
end
return PlaceAssets.run()
