# multi-instance-surfer-cli

CLI wrapper for managing multiple [Cloudron Surfer](https://docs.cloudron.io/packages/surfer/) instances. Push HTML pages, files, or entire directories to any registered instance with a single command.

## Prerequisites

- [Bun](https://bun.sh)
- [cloudron-surfer](https://www.npmjs.com/package/cloudron-surfer) (`npm i -g cloudron-surfer`)

## Install

```bash
git clone https://github.com/asi0/multi-instance-surfer-cli.git
cd multi-instance-surfer-cli
bun install
# Symlink to PATH
ln -s "$(pwd)/surf.ts" ~/.local/bin/surf
```

## Configuration

Instances are stored in `~/.config/surf/config.yml`:

```yaml
instances:
  static:
    server: https://static.crqpt.com
    token: your-api-token
  vibe:
    server: https://vibe.planb.network
    token: your-api-token
```

Get API tokens from each Surfer instance's admin panel (`/_admin/#/` → Settings).

## Usage

```bash
# Register instances
surf add static -s static.crqpt.com -t <token>
surf add vibe   -s vibe.planb.network -t <token>

# List instances
surf instances

# Push files
surf push static ./index.html /
surf push static ./dist/ /
surf push vibe ./build/ / --delete   # sync: delete remote files not in local

# List remote files
surf ls static /

# Delete remote files
surf rm static /old-page.html
surf rm static /old-dir -r
```

## License

MIT
