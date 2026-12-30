export function getAiHelp() {
  return `Flatkey CLI protocol for agents

Setup:
- Prefer browser auth: flatkey login
- Or env: FLATKEY_API_KEY=<key>
- Create a key at https://console.flatkey.ai/keys
- Or save key: flatkey onboard --api-key <key>
- Use --json for machine-readable output.

JSON mode:
- stdout contains only JSON.
- stderr contains JSON errors on failure.
- ASCII animation and human logs are disabled.
- Generation and task results share kind, model, status, state, artifacts, output and outputFormat.
- Check state for pending, completed, failed or unknown. Keep taskId to resume downloads.
- Read each artifacts entry as a path or url. For saved files, output is the first path.
- Use --out <directory> for automatic filenames or -o <file> for a named file.
- Use --prompt-file <path> to read a UTF-8 prompt. Use --dry-run to review the request first.

Commands:
- flatkey image generate --prompt "<prompt>" --json [--model <model>] [--file <path>] [--image-url <url>] [--output image.png]
- flatkey image generate --model gemini-nano-banana-3 --prompt "<prompt>" --size 16:9 --json
- flatkey image generate --prompt "<prompt>" --json --model gpt-image-2.6-flare --output-format gif [--frame-count 9] [--frame-duration-ms 200] [--quality high] [--complexity low] [--output loop.gif]
- flatkey models --type video --capabilities --json
- flatkey models --capabilities --json
- flatkey video generate --model kling-4.5-preview --prompt "<prompt>" --prompt-mode director --duration 8 --json
- flatkey video generate --prompt "<prompt>" --json [--model seedance-2.0] [--file <path>] [--image-url <url>] [--video-url <url>] [--audio-url <url>] [--ratio 16:9] [--resolution 720p] [--no-wait] [--output video.mp4]
- flatkey video generate --model seedance-2.5 --action edit --file input.mp4 --prompt "<instruction>" --json
- flatkey video generate --model grok-imagine-video --action extend --video-url <url> --duration 5 --prompt "<instruction>" --json
- flatkey video generate --model seedance-2.5 --prompt "<prompt>" --draft --no-wait --json
- flatkey video generate --model seedance-2.5 --draft-task-id <completed-draft-id> --json
- flatkey video copy --source input.mp4 --json [--model seedance-2.0] [--frame-ratio 80] [--depth-resolution 480p] [--output video.mp4]
- flatkey video status <task-id> --json
- flatkey video download <task-id> --output video.mp4 --json
- flatkey video download <task-id> --last-frame --json
- flatkey audio generate --prompt "<text>" --json [--voice-id <voice_id>] [--model eleven_multilingual_v2] [--output speech.mp3]
- flatkey audio sfx --prompt "<sound>" --json [--duration <seconds>] [--output sfx.mp3]
- flatkey audio music --prompt "<music prompt>" --json [--music-length-ms <ms>] [--output music.mp3]
- flatkey audio video-to-music --file <clip.mp4> --duration <seconds> --no-wait --json
- flatkey audio status <task-id> --json
- flatkey audio download <task-id> [--variant 0] --json
- flatkey audio voices --json
- flatkey text generate --prompt "<prompt>" --json [--model gpt-5.5] [--protocol auto|openai|anthropic|gemini] [--max-tokens 1024] [--output text.txt]
- flatkey text generate --prompt-file brief.txt --system "Write one paragraph" --out results --output-format md --json
- flatkey text decide --state "<text or JSON>" --prompt "<yes/no question>" --json
- flatkey credits --json
- flatkey status --json
- flatkey models --json [--type image|video|audio|text] [--pricing]
- flatkey login [--no-open] [--console-url <url>]
- flatkey logout
- flatkey auth status --json
- flatkey help --ai

Environment:
- FLATKEY_API_KEY: Flatkey API key.
- ROUTER_ORIGIN: Override the API router origin (generation, models, credits, status), e.g. staging router.
- CONSOLE_ORIGIN: Override the console origin (login, uploads, public rates), e.g. staging console.
- Default router: https://router.flatkey.ai
- FLATKEY_VIDEO_WAIT_TIMEOUT_MS controls how long generate waits for a video (default 600000).
- FLATKEY_AUDIO_WAIT_TIMEOUT_MS controls the wait for video-to-music tasks (default 600000).
- FLATKEY_FFMPEG_PATH and FLATKEY_FFPROBE_PATH optionally specify the executables for video conversion.

Recovery:
- Missing key: create one at https://console.flatkey.ai/keys, then run flatkey onboard --api-key <key> or set FLATKEY_API_KEY.
- Image and video commands select a compatible model from the account catalog. Set --model to use a specific model. An offline --dry-run previews the request without submitting or uploading media.
- Blocked images and empty image results exit with an error. JSON errors retain the available code, HTTP status and requestId.
- When a video error includes taskId, use video status and video download with that ID. Do not submit the same job again.
- Video files default to MP4 with H.264 video and AAC if audio is present. Compatible files need no conversion.
- On video generate, copy or download, use --output-format original to preserve the source or --output-format mov for QuickTime.
- Use --first-frame and --last-frame for local boundary images. Use --image for reference images.
- Request --return-last-frame when creating a supported video. Download that image with video download <task-id> --last-frame.
- Some settings don't work in every request. --dry-run lists them under warnings. Only add --allow-route-dependent when the setting may be ignored or the request refused.
- For Seedance 2.5, a draft is a 480p sample. Rendering the completed draft starts a separate 1080p job. Supply only its model and --draft-task-id.
- Use --no-wait with video generate or video copy to get a task ID as soon as the service accepts an asynchronous job.
- Unknown voice: run flatkey audio voices --json, then retry with a listed voice_id.
- When scoring a video, use its duration in seconds. Save the task ID and use audio download to resume.
- API failure: inspect stderr JSON or HTTP message, then retry only after fixing request or credits.
`;
}

export function getHumanHelp() {
  return `Usage: flatkey <command> [options]

Commands:
  login                         Authorize CLI in browser
  logout                        Remove saved Flatkey API key
  auth status                    Show saved auth state
  onboard --api-key <key>        Save Flatkey API key from https://console.flatkey.ai/keys
  image generate --prompt <txt>  Generate image
  image upload --file <path>     Upload local image and return a temporary URL
  video generate [options]       Generate, edit or extend a video
  video copy --source <mp4>       Recreate a 5-15s video from Depth Anything V2 motion
  video status <task-id>          Show the current video task state
  video download <task-id>        Save a completed video or its requested last frame
  audio generate --prompt <txt>  Generate speech with ElevenLabs voices
  audio sfx --prompt <txt>       Generate sound effects
  audio music --prompt <txt>     Generate music
  audio video-to-music           Score a video with Sonilo
  audio status <task-id>         Check a soundtrack task
  audio download <task-id>       Save completed soundtrack variants
  audio voices                   List available voices
  text generate --prompt <txt>   Generate text
  text decide                    Ask Jev to judge, classify or score input
  credits                        Show remaining credits
  status                         Show usage/status
  models                         List available models
  help --ai                      Print agent-focused usage guide

Global options:
  --json                         Print machine-readable JSON
  --file <path>                   Attach local media input
  --image-url <url>               Add remote image input, repeatable
  --video-url <url>               Add remote video input, repeatable
  --output, -o <file>             Write generated output to a local file
  --out <directory>              Save all files with automatic numbering
  --prompt-file <path>           Read a UTF-8 prompt instead of --prompt
  --output-format <format>       Choose a local text, image, video or soundtrack format
  --dry-run                      Preview a media request offline
  --verbose                      Print request/response logs to stderr
  --base-url <url>               Override Flatkey router URL

Environment:
  ROUTER_ORIGIN                  Override API router origin
  CONSOLE_ORIGIN                 Override console origin (login, uploads, public rates)
  --console-url <url>            Override Flatkey console URL for login

Video options:
  --action <action>              generate, edit or extend, depending on the model
  --resolution <value>           Model-specific, from 480p to 4k
  --no-wait                      Return the task ID on acceptance
  --return-last-frame            Request a downloadable final frame

Run flatkey models --capabilities for formats and options. Add --type video for video inputs and actions.

Image options (gpt image models):
  --size <size>                   Image size, e.g. 1024x1024
  --quality <quality>             Image quality, e.g. high
  --output-format <format>        png, jpeg, webp, or gif
  --frame-count <count>           2 to 16 frames with --output-format gif
  --frame-duration-ms <ms>        20 to 2000 milliseconds per GIF frame
  --complexity <level>            Animation complexity, e.g. low
`;
}

const COMMAND_HELP = {
  audio: `Usage: flatkey audio <action> [options]

Actions:
  generate --prompt <txt>        Generate speech
  sfx --prompt <txt>             Generate sound effects
  music --prompt <txt>           Generate music
  video-to-music                 Send one video to Sonilo with --duration in seconds
  status <task-id>               Check the soundtrack task
  download <task-id>             Save all tracks or select one with --variant
  voices                         List available voices

Options:
  --json                         Print machine-readable JSON
  --output, -o <file>             Write generated output to a local file
  --model <model>                Override model id
  --voice-id <voice_id>           Voice id for speech generation
  --duration <seconds>            Duration for sound effects
  --music-length-ms <ms>          Music length in milliseconds
  --help                         Show audio help`,
  "audio generate": `Usage: flatkey audio generate --prompt <txt> [options]

Options:
  --voice-id <voice_id>           Voice id
  --model <model>                Model id, default eleven_multilingual_v2
  --stability <0..1>              Voice stability
  --similarity-boost <0..1>       Voice similarity boost
  --style <0..1>                 Voice style
  --output, -o <file>             Write speech file
  --json                         Print machine-readable JSON`,
  "audio music": `Usage: flatkey audio music --prompt <txt> [options]

To score a video, use flatkey audio video-to-music --help.
The alias audio music --model sonilo-video-to-music accepts the same options.

Options:
  --music-length-ms <ms>          Music length in milliseconds
  --output, -o <file>             Write music file
  --json                         Print machine-readable JSON`,
  "audio video-to-music": `Usage: flatkey audio video-to-music (--file <clip> | --video-url <url>) --duration <seconds> [options]

  --model <id>                   sonilo-video-to-music (default)
  --file <path>                  Local MP4 or MOV
  --video-url <url>              Remote HTTP or HTTPS video
  --duration <seconds>           Source duration, positive and at most 3600. Fractions allowed
  --prompt <txt>                 Music direction
  --segments <json>              Timing instructions as JSON
  --preserve-speech <true|false> Retain speech from the clip
  --ducking <true|false>         Lower music under speech
  --variants <count>             1 to 10 tracks, default 1
  --output-format <format>       mp3, m4a or wav. Defaults to the output extension, then mp3
  --output, -o <file>            Save the first track here and number additional files
  --no-wait                      Return a task ID for audio status and audio download
  --dry-run                      Preview without reading, uploading or submitting a video
  --json                         Print machine-readable JSON

Example:
  flatkey audio video-to-music --file clip.mp4 --duration 12.5 --preserve-speech --dry-run`,
  "audio status": `Usage: flatkey audio status <task-id> [--json]

Check a Sonilo video-to-music task once. You can also pass --task-id <id>.`,
  "audio download": `Usage: flatkey audio download <task-id> [--variant <index>] [--output-format <format>] [-o <file>] [--json]

Download every completed track by default. --variant 0 selects only the first track.
Use --output-format mp3, m4a or wav to match the submitted audio format.`,
  "audio sfx": `Usage: flatkey audio sfx --prompt <txt> [options]

Options:
  --duration <seconds>            Sound effect duration
  --output, -o <file>             Write sound effect file
  --json                         Print machine-readable JSON`,
  "audio voices": `Usage: flatkey audio voices [options]

Options:
  --json                         Print machine-readable JSON`,
  credits: `Usage: flatkey credits [options]

Options:
  --json                         Print machine-readable JSON`,
  auth: `Usage: flatkey auth <action> [options]

Actions:
  status                         Show saved auth state

Options:
  --json                         Print machine-readable JSON`,
  "auth status": `Usage: flatkey auth status [options]

Options:
  --json                         Print machine-readable JSON`,
  help: `Usage: flatkey help [command] [options]

Options:
  --ai                           Print agent-focused usage guide`,
  image: `Usage: flatkey image <command> [options]

Commands:
  generate --prompt <txt>        Generate image
  upload --file <path>           Upload local image and return a temporary URL

Options:
  --json                         Print machine-readable JSON`,
  "image upload": `Usage: flatkey image upload --file <path> [options]

Options:
  --file <path>                  Local image file to upload
  --dry-run                      Preview the upload offline
  --json                         Print machine-readable JSON`,
  "image generate": `Usage: flatkey image generate --prompt <txt> [options]

Options:
  --model <model>                Account model id for GPT Image, Gemini, Seedream, or Grok
                                 Includes gemini-nano-banana-3 for generation and editing
  --size <size>                  Model-specific image size or resolution
  --ratio, --aspect <ratio>      Gemini or Grok Imagine aspect ratio, e.g. 16:9
  --quality <quality>             Image quality for supported models
  --n <count>                    Number of images for supported models
  --response-format <value>      url or b64_json for GPT Image, Seedream and Grok
  --output-format <format>       png, jpeg (jpg), webp or GPT Image 2.6 gif
  --output-compression <0..100>  GPT Image JPEG or WebP compression
                                 FFmpeg converts still images when the returned format differs
  --frame-count <count>           2 to 16 frames with --output-format gif on GPT Image 2.6
  --frame-duration-ms <ms>        20 to 2000 milliseconds per GIF frame on GPT Image 2.6
  --complexity <level>            Animation complexity, e.g. low; gpt image models only
  --watermark <true|false>        Seedream's "AI-generated" mark in the corner, default false
  --file <path>                  Local image input, repeatable
  --image-url <url>               Remote image input, repeatable
  --output, -o <file>             Write image file
  --json                         Print machine-readable JSON`,
  models: `Usage: flatkey models [options]

Options:
  --type <type>                  Filter: image, video, audio, or text
  --pricing                      Show published PLG rates in USD
  --capabilities                 Show CLI formats and parameters for each model
                                 Includes video actions, durations, resolutions and inputs
  --json                         Print machine-readable JSON`,
  login: `Usage: flatkey login [options]

Options:
  --no-open                      Print approval URL without opening a browser
  --console-url <url>            Override Flatkey console URL
  --json                         Print machine-readable JSON`,
  logout: `Usage: flatkey logout [options]

Options:
  --json                         Print machine-readable JSON`,
  onboard: `Usage: flatkey onboard --api-key <key>

Create a Flatkey API key first:
  https://console.flatkey.ai/keys

Options:
  --api-key <key>                Flatkey API key to save`,
  status: `Usage: flatkey status [options]

Options:
  --json                         Print machine-readable JSON`,
  text: `Usage: flatkey text <action> [options]

  generate --prompt <txt>        Generate text with a chat model
  decide                         Ask Jev to judge, classify or score input

Use flatkey text generate --help or flatkey text decide --help for options.`,
  "text decide": `Usage: flatkey text decide [--state <text-or-json>] (--prompt <question> | --questions <json>) [options]

  --model <id>                   typesafe/jev-1.13 (default)
  --state <value>                Text, JSON object or list to evaluate
  --prompt <question>            One yes/no question. Read the probability in answers.answer.noul
  --questions <json>             Named questions with type noul, choice or score and instructions
  --output-format json           Save the answers object
  --output, -o <file>            Write the answers object as JSON
  --dry-run                      Preview the decisions request offline
  --json                         Include model, answers and usage

Examples:
  flatkey text decide --state "Send my order today" --prompt "Is this urgent?" --json
  flatkey text decide --state "blue" --questions '{"color":{"type":"choice","instructions":"Pick a color","criteria":{"blue":"Blue","red":"Red"}}}' --dry-run`,
  "text generate": `Usage: flatkey text generate --prompt <txt> [options]

Auto routes glm-5.4 and glm-5.3-flashx to Messages, gemini-3.8-flash to
generateContent, and other chat models to Chat Completions.
For typesafe/jev-1.13, see flatkey text decide --help.

Options:
  --model <model>                Model id, default gpt-5.5
  --protocol <name>              auto (default), openai, anthropic or gemini
  --max-tokens <count>           Positive integer. Messages defaults to 1024
  --max-completion-tokens <n>    OpenAI completion budget, exclusive with --max-tokens
  --system <text>                System instructions
  --temperature <value>          0 to 2, or 0 to 1 for Anthropic
  --top-p <value>                0 to 1. Choose this or temperature for Anthropic
  --stop <text>                  Stop sequence, repeatable
  --seed <integer>               OpenAI or Gemini random seed
  --reasoning-effort <value>     OpenAI none, minimal, low, medium, high or xhigh
  --output-format <format>       txt (default), md or json with a text field
  --output, -o <file>             Write text file
  --json                         Print machine-readable JSON

Use flatkey models --type text --capabilities to inspect CLI parameters.
Individual models can restrict sampling and reasoning options.`,
  version: `Usage: flatkey version [options]

Aliases:
  flatkey --version
  flatkey -v

Options:
  --json                         Print machine-readable JSON`,
  video: `Usage: flatkey video <command> [options]

Commands:
  generate [options]             Create a video or apply --action edit or extend
  copy --source <mp4>            Recreate a 5-15s video from local depth motion
  status <task-id>               Show the current video task state
  download <task-id>             Save the video or use --last-frame for the final image

Videos default to MP4 with H.264 video and AAC audio when present.
Install FFmpeg with ffprobe for files that need conversion.

Run flatkey video generate --help for examples.
Run flatkey models --type video --capabilities to see your available video models.`,
  "video copy": `Usage: flatkey video copy --source <mp4> [options]

Options:
  --source <mp4>                  Local source video, must be 5-15 seconds
  --frame-ratio <20..100>         Percent of frames kept for depth, default 100
  --depth-resolution <value>      original, 480p, or 320p; default 480p
  --depth-location <dir>          Directory for temporary depth video files
  --keep-depth                    Keep generated depth video and reference frames
  --model <model>                Select a video model available to your account
  --prompt <txt>                 Prompt override for copy generation
  --duration <seconds>            Match the source (5-15s). Output uses whole seconds
  --ratio <value>                 Aspect ratio supported by the selected model
  --resolution <value>            Output resolution supported by the selected model
  --no-wait                      Return the task ID on acceptance
  --generate-audio <true|false>   Set the soundtrack on supported models
  --fps <fps>                    Seedance uses 24 fps
  --output-format <format>       mp4 (default, H.264 with AAC if present), mov or original
  --output, -o <file>             Write video file
  --json                         Print machine-readable JSON`,
  "video generate": `Usage: flatkey video generate [--prompt <txt>] [options]

Model and output:
  --model <id>                   Pin a model or let the CLI select a compatible one
  --action <action>              generate (default), edit or extend
  --duration <seconds>           Whole seconds. Omit for edits that follow the source
  --ratio, --aspect <value>      e.g. 16:9 or 9:16. Seedance 2.5 first frames use adaptive
  --resolution <value>           768P or 2K for MiniMax H3. Other tiers depend on the model
  --generate-audio <true|false>  Set the soundtrack when supported
  --output-format <format>       mp4 (default, H.264 with AAC if present), mov or original
  --output, -o <file>            Write the completed video to this file
  --no-wait                      Return a task ID when accepted
  --dry-run                      Preview the request without uploading or submitting
  --json                         Print machine-readable JSON

Media inputs:
  --file <path>                  Local image or MP4/MOV video, repeatable
  --image <file>                 Local reference image, repeatable
  --image-url <url>              Reference image URL, repeatable
  --video-url <url>              Reference video or edit/extension source
  --audio-url <url>              Reference audio URL, repeatable
  --first-frame <file>           Local opening frame
  --last-frame <file>            Local closing frame
  --first-frame-url <url>        Opening frame URL
  --last-frame-url <url>         Closing frame URL

Model-specific controls:
  --prompt-mode <mode>           director or precision for Kling 4.5 text-to-video only
  --seed <integer>               Random seed
  --enhance-prompt <true|false>  Prompt enhancement for Wan, HappyWan or Magi-2
  --watermark <true|false>       Set a watermark when supported
  --camera-fixed <true|false>    Request a locked camera. Seedance may ignore it
  --fps <fps>                    Seedance uses 24 fps
  --return-last-frame            Request a last frame from HappyWan or Seedance. Seedance may ignore it
  --draft                        Create a 480p Seedance 2.5 sample
  --draft-task-id <id>           Render a completed sample at 1080p using the same model
  --allow-route-dependent        Submit even if a requested setting may be ignored or refused

Video conversion uses ffmpeg and ffprobe. Use --output-format original to keep
the source file. Match the filename extension to the requested format.

Seedance may ignore a camera lock or a last frame. Grok may refuse a request
without a prompt, with more than seven reference images, with audio controls
or with a closing frame. Use --dry-run to check these settings before submission.

Examples:
  flatkey models --type video --capabilities
  flatkey video generate --model kling-4.5-preview --resolution 480p --duration 8 --prompt "Pan right" --prompt-mode director --dry-run
  flatkey video generate --model kling-4.0 --prompt "Pan right" --first-frame start.jpg --last-frame end.jpg --dry-run
  flatkey video generate --model seedance-2.5 --action edit --file input.mp4 --prompt "Add mist" --dry-run
  flatkey video generate --model grok-imagine-video --action extend --file input.mp4 --prompt "Continue the pan" --duration 5 --dry-run`,
  "video status": `Usage: flatkey video status <task-id> [--json]

Use --task-id <id> or supply the ID after status. This queries the existing task once.`,
  "video download": `Usage: flatkey video download <task-id> [--output-format <format>] [--last-frame] [-o <file>] [--json]

Use --task-id <id> or supply the ID after download. The command checks the task state and saves the completed video.
The default is MP4 with H.264 video and AAC audio when present. Conversion uses ffmpeg and ffprobe.
Use --output-format original to preserve the source or --output-format mov for QuickTime.
Use --last-frame to save the image requested with --return-last-frame at generation time.
For a frame, choose --output-format png, jpeg or webp. A .mov video filename selects QuickTime.`,
};

export function getCommandHelp(group, action) {
  const key = action ? `${group} ${action}` : group;
  const help = COMMAND_HELP[key];
  if (!help) {
    throw new Error(`Unknown help topic: ${key}`);
  }
  const additions = [];
  if (["generate", "copy", "decide", "sfx", "music", "video-to-music"].includes(action)) {
    additions.push("  --prompt-file <path>           Read a UTF-8 file instead of --prompt");
  }
  if (additions.length || action === "download") {
    additions.push("  --out <directory>              Save numbered files instead of using -o <file>");
  }
  if (["video generate", "video copy", "audio video-to-music"].includes(key)) {
    additions.push("  --wait-timeout <seconds>       Wait up to this many seconds (default 600)",
      "  --poll-interval <seconds>      Seconds between task checks. Omit both flags with --no-wait");
  }
  return additions.length ? help + "\n\nInput and output options\n" + additions.join("\n") : help;
}
