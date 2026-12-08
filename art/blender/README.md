# Random Chess Blender workflow

Open `chess-models.blend` in Blender. Its eight collections started with the shapes currently in the game, including both jumper models. Work in the corresponding collection when remodeling a piece. Import reference illustrations as Blender image empties for orthographic modeling.

Run these commands from the game folder:

```powershell
node art/blender/workflow.mjs open
node art/blender/workflow.mjs check knight
node art/blender/workflow.mjs render knight
node art/blender/workflow.mjs publish knight
```

Save the Blender file before running check, render, or publish. Omit the model names to process every collection, or pass several names after the command. Render writes front, side, and three-quarter PNGs to `art/blender/renders/`. Publish validates the selected collections, backs up the saved Blender file and previous game asset under `art/blender/backups/`, and updates `src/models/chess-models.ts`. Include both the Blender source and generated module when sharing a model change.

The launcher checks `Documents/blender/blender.exe`, then Blender on PATH. To choose a different installation, set `$env:BLENDER_EXE` to the executable path. `node art/blender/workflow.mjs init` seeds a fresh authoring file from the game when the source file is absent.

## Modeling and export

- A tile is one Blender unit. Place the center of the model's base at its collection origin. Blender Z is up. Blender +Y points toward the far side for a white piece. Move or rotate the collection's origin Empty to stage models without changing their export orientation.
- Add extra props as direct subcollections of **Game Assets**. Use a unique identifier such as `circusPedestal`. Give each collection one Empty with the custom property `game_origin` set to true. Parent the mesh objects to it so they move with the origin. Export includes meshes in that collection and its child collections. Set an object's `game_ignore` property to true to omit a reference or work-in-progress mesh.
- Keep the piece collection names as saved in the starter file so the game can match their kinds. Set `head_cut` on each piece's origin Empty to the local height of the seam used by Off With Their Heads. The optional bishop recess uses `game_surface = "recess"` and the knight gemstones use `game_surface = "eyes"`. Keep these meshes above the seam.
- Export uses evaluated static meshes, triangulation, and Blender's per-corner normals. The game applies its own white and black finishes and card effects. Blender materials, textures, rigs, and animation are outside this exporter’s format.
- A published piece replaces its current geometry in the game. Published props are selectable in the inspector and available to the renderer by model name. Placing a prop during a match belongs to the game feature that uses it.

Start the game server and open [the model inspector](http://127.0.0.1:4173/models). It uses the game's WebGL renderer and shows both side colors. Use **Reload published models** after publishing. Rendering previews and checking a model are local operations.
