# コンテナイメージの利用

コンテナイメージ `ghcr.io/vivliostyle/cli` には、Vivliostyle CLI、Node.js、Chrome、Noto フォントが含まれています。また、フォントを含まない軽量な [slim イメージ](#slim-イメージ) もあります。コンテナイメージでビルドすると出力時の環境を固定でき、出力結果がホストの OS やフォントに左右されなくなります。ホストに Node.js や Vivliostyle CLI をインストールする必要もありません。

このページでは Docker を使用します。事前に [Docker をインストール](https://docs.docker.com/get-started/get-docker/) してください。

v11 以前の `renderMode: docker` を使用していた場合は、[`renderMode: docker` からの移行](#rendermode-docker-からの移行) も参照してください。

## 出版物のビルド

`vivliostyle.config.js` を含むディレクトリで、以下のコマンドを実行します。

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build
```

- `--rm` は、ビルド後にコンテナを削除する指定です。
- `-v "$(pwd):/data"` は、カレントディレクトリをコンテナの作業ディレクトリ `/data` にマウントする指定です。出力ファイルはカレントディレクトリに書き込まれます。
- イメージ名より後の引数は `vivliostyle` コマンドに渡されます。`build` コマンドのすべてのオプションを使用できます。

> [!IMPORTANT]
> 自動生成された `vivliostyle.config.js` は `@vivliostyle/cli` を読み込みます。プロジェクトに `node_modules` がある場合は、そこにインストールされたものが使われます。macOS や Windows でインストールしたパッケージはコンテナ内で動作しないため、`Cannot find native binding` などのエラーでビルドに失敗します。この場合は、[プロジェクトの依存パッケージを使用する](#プロジェクトの依存パッケージを使用する) の手順に従い、コンテナ内で依存パッケージをインストールしてください。

構成ファイルを使わずにビルドすることもできます。

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build manuscript.md -s A4 -o output.pdf
```

`$(pwd)` は bash や zsh などのシェルで使用できます。Windows では、`-v` オプションの `$(pwd)` の部分を置き換え、PowerShell では `-v "${PWD}:/data"`、コマンドプロンプトでは `-v "%cd%:/data"` と指定してください。

## イメージの選び方

### タグ

イメージのタグは Vivliostyle CLI のバージョンに対応しています。同梱されるブラウザのバージョンもこの指定によって変わります。常に同じ結果を得たい場合は、`12.0.0` のようにバージョンを明示的に指定してください。

| タグ | バージョン |
| --- | --- |
| `12.0.0` | 12.0.0 に固定 |
| `12.0` | 12.0.x の最新版 |
| `12` | 12.x の最新版 |
| `latest` | 最新のリリース |

Docker はダウンロード済みのイメージの更新を確認しないため、`latest` などのタグを更新するには `docker pull` を実行します。

### slim イメージ

各タグには、`12.0.0-slim` や `latest-slim` のように末尾に `-slim` を付けた軽量版があります。通常のイメージよりサイズが大幅に小さく、CI のようにイメージを頻繁にダウンロードする環境に向いています。使い方は同じですが、同梱のブラウザでのビルドに必要なものだけが含まれています。

| | 通常 | slim |
| --- | --- | --- |
| Noto フォント | 含む | 含まない |
| 同梱以外のブラウザ | 指定するとダウンロードされる | 非対応 |
| `apt-get install` によるパッケージの追加 | 可能 | パッケージ管理情報を修復しない限り不可 |

slim イメージは、使用するフォントをすべてプロジェクトで用意している場合に使用してください。フォントのない文字は四角い記号（豆腐）で表示され、ビルドはエラーにならないため、切り替えた際は出力を確認してください。フォントを用意する方法は [フォント](#フォント) を参照してください。迷う場合は通常のイメージを使用してください。

## フォント

ホストにインストールされているフォントは、コンテナ内では利用できません。通常のイメージには Noto フォントが含まれており、ヒラギノ明朝 ProN や游ゴシックなど主要な日本語フォントの名前は、Noto Serif CJK JP または Noto Sans CJK JP に置き換えられます。その他のフォントを使用するには、フォントファイルをプロジェクトに配置して `@font-face` で指定するか、Web フォントを使用してください。

```css
@font-face {
  font-family: 'My Font';
  src: url('./fonts/MyFont.woff2') format('woff2');
}
```

slim イメージには本文用のフォントが含まれておらず、フォント名の置き換えも行われません。コードブロックや記号のフォントも含め、使用するフォントをすべて用意してください。`@font-face` の代わりに、フォントファイルのディレクトリを `/usr/share/fonts` 以下のディレクトリにマウントし、フォント名で指定することもできます。

```sh
docker run --rm -v "$(pwd):/data" -v "$(pwd)/fonts:/usr/share/fonts/mounted:ro" ghcr.io/vivliostyle/cli:latest-slim build
```

## プロジェクトの依存パッケージを使用する

ここまでのコマンドでは、イメージに含まれる Vivliostyle CLI を使用します。プロジェクトに `package.json` があり、そこで指定したパッケージや Vivliostyle CLI のバージョンを使用したい場合は、コンテナ内で依存パッケージをインストールし、インストールされたコマンドを実行します。

```sh
docker run --rm -v "$(pwd):/data" --entrypoint npm ghcr.io/vivliostyle/cli:12.0.0 ci
docker run --rm -v "$(pwd):/data" --entrypoint /data/node_modules/.bin/vivliostyle ghcr.io/vivliostyle/cli:12.0.0 build
```

- `npm ci` には `package-lock.json` が必要です。ない場合は、代わりに `npm install` を使用してください。
- イメージのバージョンは、`package.json` の Vivliostyle CLI のバージョンに合わせてください。異なる場合、Vivliostyle CLI が必要とするブラウザがイメージに含まれず、実行のたびにダウンロードされることがあります。slim イメージでは、この場合ビルドに失敗します。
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

## CI での利用

以下は GitHub Actions の例です。使用するフォントをすべてプロジェクトで用意している場合は、`12.0.0-slim` などの [slim イメージ](#slim-イメージ) を使用するとダウンロード時間を短縮できます。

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

## 注意点

### プレビュー

`preview` コマンドは、コンテナ内ではそのままでは使用できません。プレビュー用のブラウザもコンテナ内で起動し、そのウィンドウがホストの画面に表示されないためです。プレビューするには、ホストに Vivliostyle CLI をインストールして実行してください。

### ファイルの権限

コンテナは UID 1000 のユーザーで実行されます。Linux で自分の UID がこれと異なる場合、ファイルの書き込みに失敗したり、出力ファイルの所有者が別のユーザーになったりすることがあります。`--user` で自分の UID と GID を指定してください。

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build
```

`--user` を指定して `npm` を実行する場合は、既定のキャッシュディレクトリに書き込めないため、`-e npm_config_cache=/tmp/.npm` も追加してください。

### ブラウザのバージョン

イメージに含まれるブラウザは、既定のバージョンの Chrome のみです。`browser` オプションで別のブラウザを指定すると、通常のイメージでは、ビルド後にコンテナが削除されるため、実行のたびにダウンロードされます。slim イメージは同梱のブラウザにのみ対応しています。

これは `vivliostyle create` が生成した `vivliostyle.config.js` にも当てはまります。生成時点の Chrome のバージョンが `browser: "chrome@160.0.8195.19"` のように書き込まれているためです。プロジェクトの作成に使用した Vivliostyle CLI のバージョンがイメージと異なる場合は、`browser` オプションを取り除くと同梱のブラウザが使われます。

### メモリと速度

大きな出版物のビルドが途中で止まる場合や極端に遅い場合は、Docker に割り当てるメモリを増やしてください。Windows では、Windows 側のファイルシステムにあるディレクトリをマウントすると低速になります。プロジェクトを WSL 2 側のファイルシステムに置くと改善します。

## `renderMode: docker` からの移行

これまで Vivliostyle CLI の内蔵機能として Docker を使用していた `renderMode` と `image` オプションは v12 で削除されました。背景については [#823](https://github.com/vivliostyle/vivliostyle-cli/issues/823) を参照してください。構成ファイルからこれらのオプションを取り除き、代わりに `docker run` を使用します。

- `renderMode` に `'docker'` を指定していた場合は、`docker run` を使用してビルドするように変更してください。`'local'` を指定していた場合は、オプションを取り除いてください。
- `image` オプションは、`docker run` のイメージ指定に置き換えてください。
- `vivliostyle create` で生成したプロジェクトの場合は、[ブラウザのバージョン](#ブラウザのバージョン) の説明に従い、`browser` オプションも確認してください。

たとえば、`vivliostyle build manuscript.md --render-mode docker -o output.pdf` は以下のようになります。

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build manuscript.md -o output.pdf
```

`renderMode: docker` は PDF の描画だけをコンテナで行い、それ以外の処理はホストで実行していました。`docker run` ではビルド全体をコンテナ内で実行するため、以下の違いがあります。

- `documentProcessor` などの関数を含め、構成ファイルもコンテナ内で実行されます。構成ファイルでパッケージを読み込んでいる場合は、[プロジェクトの依存パッケージを使用する](#プロジェクトの依存パッケージを使用する) の手順でインストールしてください。
- マウントしたディレクトリの外にあるファイルは参照できません。親ディレクトリのファイルを使用している場合は、親ディレクトリをマウントし、`-w` で作業ディレクトリを指定します（例: `-v "$(pwd)/..:/data" -w /data/book`）。
- `localhost` はコンテナ自身を指します。Docker Desktop でホスト上のサーバーを参照するには `host.docker.internal` を使用します。
- 1 回のビルドで Docker とローカルの描画を使い分けていた場合は、2 つのコマンドに分け、それぞれの出力先を `-o` で指定します。ただし、`-o` は出力ごとの `pdfPostprocess` も含めて `output` の設定全体を置き換え、構成ファイル内のすべてのタスクに適用されます。出力ごとの設定や複数のタスクを使用している場合は、代わりに構成ファイルを分け、それぞれを `-c` で指定してください。

同じく Docker を使用していた `preflight` と `pressReady` オプションについては、[印刷用 PDF の生成](./special-output-settings.md#印刷用-pdf-の生成) を参照してください。

## その他のコンテナランタイム

このイメージは、OCI 互換のほかのランタイムでも使用できます。Vivliostyle CLI では個別のランタイムのサポートは行いませんが、コントリビューターによる以下の記事が参考になります。

- [WSL containers](https://qiita.com/u1f992/items/f1b473a4911131f75fb5)（Windows）
- [apple/container](https://qiita.com/u1f992/items/1e7271d08bc42593c462)（macOS）
