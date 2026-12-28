# コンテナイメージの利用

コンテナイメージ `ghcr.io/vivliostyle/cli` には、Vivliostyle CLI、Node.js、Chrome、Noto フォントが含まれています。このイメージでビルドすると出力時の環境を固定でき、結果がホストの OS やフォントに左右されなくなります。ホストに Node.js や Vivliostyle CLI をインストールする必要もありません。

このページでは Docker を使用します。事前に [Docker をインストール](https://docs.docker.com/get-started/get-docker/) してください。

## 出版物のビルド

`vivliostyle.config.js` を含むディレクトリで、以下のコマンドを実行します。

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build
```

- `--rm` は、ビルド後にコンテナを削除する指定です。
- `-v "$(pwd):/data"` は、カレントディレクトリをコンテナの作業ディレクトリ `/data` にマウントする指定です。出力ファイルはカレントディレクトリに書き込まれます。
- イメージ名より後の引数は `vivliostyle` コマンドに渡されます。`build` コマンドのすべてのオプションを使用できます。

構成ファイルを使わずにビルドすることもできます。

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build manuscript.md -s A4 -o output.pdf
```

`$(pwd)` は bash や zsh などのシェルで使用できます。Windows では、`-v` オプションを以下のように置き換えてください。

| シェル | オプション |
| --- | --- |
| PowerShell | `-v "${PWD}:/data"` |
| コマンドプロンプト | `-v "%cd%:/data"` |

`preview` コマンドはブラウザのウィンドウを開くため、コンテナの画面をホストに転送する設定が必要です。このページでは扱いません。`preview` は、ホストにインストールした Vivliostyle CLI で実行してください。

## タグの選び方

イメージのタグは Vivliostyle CLI のバージョンに対応しています。

| タグ | バージョン |
| --- | --- |
| `12.0.0` | 12.0.0 に固定 |
| `12.0` | 12.0.x の最新版 |
| `12` | 12.x の最新版 |
| `latest` | 最新のリリース |

同梱されるブラウザもバージョンによって変わります。常に同じ結果を得たい場合は、`12.0.0` のようにバージョンをすべて指定してください。Docker はダウンロード済みのイメージの更新を確認しないため、`latest` などのタグを更新するには `docker pull` を実行します。

## `renderMode: docker` からの移行

`renderMode` と `image` オプションは v12 で削除されました。背景については [#823](https://github.com/vivliostyle/vivliostyle-cli/issues/823) を参照してください。構成ファイルからこれらのオプションを取り除き、代わりに `docker run` を使用します。

| 変更前 | 変更後 |
| --- | --- |
| `renderMode: 'docker'`、`--render-mode docker` | `docker run` で `build` を実行する |
| `renderMode: 'local'`、`--render-mode local` | オプションを取り除く |
| `image: 'ghcr.io/vivliostyle/cli:12.0.0'`、`--image` | `docker run` コマンドでイメージを指定する |

たとえば、`vivliostyle build manuscript.md --render-mode docker -o output.pdf` は以下のようになります。

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build manuscript.md -o output.pdf
```

`renderMode: docker` は PDF の描画だけをコンテナで行い、それ以外の処理はホストで実行していました。`docker run` ではビルド全体をコンテナ内で実行するため、以下の違いがあります。

- `documentProcessor` などの関数を含め、構成ファイルもコンテナ内で実行されます。構成ファイルでパッケージを読み込んでいる場合は、[プロジェクトの依存パッケージを使用する](#プロジェクトの依存パッケージを使用する) の手順でインストールしてください。
- マウントしたディレクトリの外にあるファイルは参照できません。親ディレクトリのファイルを使用している場合は、親ディレクトリをマウントし、`-w` で作業ディレクトリを指定します（例: `-v "$(pwd)/..:/data" -w /data/book`）。
- `localhost` はコンテナ自身を指します。Docker Desktop でホスト上のサーバーを参照するには `host.docker.internal` を使用します。
- 1 回のビルドで Docker とローカルの描画を使い分けていた場合は、2 つのコマンドに分け、それぞれの出力先を `-o` で指定します。

同じく Docker を使用していた `preflight` と `pressReady` オプションについては、[印刷用 PDF の生成](./special-output-settings.md#印刷用-pdf-の生成) を参照してください。

## プロジェクトの依存パッケージを使用する

ここまでのコマンドでは、イメージに含まれる Vivliostyle CLI を使用します。プロジェクトに `package.json` があり、そこで指定したパッケージや Vivliostyle CLI のバージョンを使用したい場合は、コンテナ内で依存パッケージをインストールし、インストールされたコマンドを実行します。

```sh
docker run --rm -v "$(pwd):/data" --entrypoint npm ghcr.io/vivliostyle/cli:12.0.0 ci
docker run --rm -v "$(pwd):/data" --entrypoint /data/node_modules/.bin/vivliostyle ghcr.io/vivliostyle/cli:12.0.0 build
```

- `npm ci` には `package-lock.json` が必要です。ない場合は、代わりに `npm install` を使用してください。
- イメージのバージョンは、`package.json` の Vivliostyle CLI のバージョンに合わせてください。異なる場合、Vivliostyle CLI が必要とするブラウザがイメージに含まれず、実行のたびにダウンロードされることがあります。
- OS によって内容が異なるパッケージがあります。ホストでインストールした `node_modules` がある場合は、削除してからコンテナ内でインストールしてください。逆の場合も同様です。

## Docker Compose でコマンドを固定する

Docker Compose を使用すると、イメージとマウントの設定をプロジェクトに残せます。OS によらず同じコマンドで実行できます。以下のような `compose.yaml` を作成してください。

```yaml
services:
  vivliostyle:
    image: ghcr.io/vivliostyle/cli:12.0.0
    volumes:
      - .:/data
```

```sh
docker compose run --rm vivliostyle build
```

## 注意点

### フォント

ホストにインストールされているフォントは、コンテナ内では利用できません。イメージには Noto フォントが含まれており、ヒラギノ明朝 ProN や游ゴシックなど主要な日本語フォントの名前は、Noto Serif CJK JP または Noto Sans CJK JP に置き換えられます。その他のフォントを使用するには、フォントファイルをプロジェクトに配置して `@font-face` で指定するか、Web フォントを使用してください。

```css
@font-face {
  font-family: 'My Font';
  src: url('./fonts/MyFont.woff2') format('woff2');
}
```

### ファイルの権限

コンテナは UID 1000 のユーザーで実行されます。Linux で自分の UID がこれと異なる場合、ファイルの書き込みに失敗したり、出力ファイルの所有者が別のユーザーになったりすることがあります。`--user` で自分の UID と GID を指定してください。

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build
```

`--user` を指定して `npm` を実行する場合は、既定のキャッシュディレクトリに書き込めないため、`-e npm_config_cache=/tmp/.npm` も追加してください。

### ブラウザのバージョン

イメージに含まれるブラウザは、既定のバージョンの Chrome のみです。`browser` オプションで別のブラウザを指定すると、ビルド後にコンテナが削除されるため、実行のたびにダウンロードされます。

### メモリと速度

大きな出版物のビルドが途中で止まる場合や極端に遅い場合は、Docker に割り当てるメモリを増やしてください。Windows では、Windows 側のファイルシステムにあるディレクトリをマウントすると低速になります。プロジェクトを WSL 2 側のファイルシステムに置くと改善します。

## CI での利用

以下は GitHub Actions の例です。

```yaml
name: Build
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: |
          docker run --rm --user "$(id -u):$(id -g)" \
            -v "$PWD:/data" ghcr.io/vivliostyle/cli:12.0.0 build -o output.pdf
      - uses: actions/upload-artifact@v4
        with:
          name: output
          path: output.pdf
```

## その他のコンテナランタイム

このイメージは、OCI 互換のほかのランタイムでも使用できます。Vivliostyle CLI では個別のランタイムのサポートは行いませんが、コントリビューターによる以下の記事が参考になります。

- [WSL containers](https://qiita.com/u1f992/items/f1b473a4911131f75fb5)（Windows）
- [apple/container](https://qiita.com/u1f992/items/1e7271d08bc42593c462)（macOS）
