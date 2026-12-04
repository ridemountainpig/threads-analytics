# Threads Analytics macOS インストールガイド

[繁體中文](./install-macos-zh.md) | [English](./install-macos.md) | 日本語

[デスクトップ版 README に戻る](../README-ja.md)

Threads Analytics デスクトップ版では、Threads のデータを Mac 内に保存します。Node.js、pnpm、PostgreSQL を別途インストールする必要はありません。

## 動作要件

- macOS 11 以降
- Apple Silicon 搭載 Mac（M1 以降）
- アカウント接続用の Threads アクセストークン

現在、Intel Mac（x86_64）版は提供していません。

## ダウンロードとインストール

1. [Threads Analytics Releases](https://github.com/ridemountainpig/threads-analytics/releases) を開き、最新のリリースを選びます。プレビュー版は **Pre-release** と表示され、**Latest** には含まれません。
2. **Assets** から、`Threads-Analytics-<version>-macos-arm64.dmg` のようにファイル名が `macos-arm64.dmg` で終わる DMG をダウンロードします。
3. DMG をダブルクリックすると、**Threads Analytics** と「アプリケーション」フォルダへのショートカットが並んだウインドウが開きます。
4. **Threads Analytics** を「アプリケーション」の上へドラッグします。
5. 「アプリケーション」から **Threads Analytics** を開き、Finder のサイドバーで **Threads Analytics** ディスクを取り出します。

1.1.0 以前のリリースは ZIP（`…-macos-arm64.zip`）のみです。Finder で開き、展開された **Threads Analytics** を「アプリケーション」へドラッグしてください。新しいリリースにも ZIP が含まれますが、これはインストール済みの App が自動アップデートに使うもので、インストールには不要です。

インストールファイルは、このプロジェクトの GitHub Releases からのみダウンロードしてください。

## 初回セットアップ

デスクトップ版にサインイン用パスワードはありません。App を開いた後、次の手順で設定します。

1. サイドバーの「設定」を選択します。
2. 「Threads アカウントを追加」を選択します。
3. Threads アクセストークンを貼り付けます。
4. 最初の同期が完了するまで待ちます。所要時間はアカウントの投稿数によって異なります。

アクセストークンをまだ取得していない場合は、[Threads アクセストークンの生成方法](../../public/token-generate-step/README-ja.md)を参照してください。

## 初めて開く場合

リリースは Developer ID で署名され、Apple の公証を受けています。ダウンロードしたバージョンを初めて開くと、インターネットからダウンロードした App を開くかどうかを macOS が確認します。「開く」を選択してください。

代わりに、Threads Analytics にマルウェアが含まれていないことを検証できないというメッセージが表示された場合、そのファイルは公証の導入前に公開されたリリースか、このプロジェクトの GitHub Releases 以外から入手したものです。ゴミ箱に移動し、GitHub Releases から最新バージョンをダウンロードしてください。それでも警告が表示される場合は、macOS のバージョンとエラー画面を、その Release または GitHub Issues で報告してください。出所不明のターミナルコマンドを実行して Gatekeeper を無効にしないでください。

<a id="updating"></a>

## App のアップデート

デスクトップ版は GitHub Releases に新しいバージョンがあるかを確認し、見つかるとダッシュボード上部に通知を表示します。**Pre-release** と表示されたままのリリースは通知されません。インストール済みのバージョンと更新状況は「設定」→「このアプリについて」でも確認できます。

アップデートするには、更新の通知または「設定」→「このアプリについて」で「インストール」を選択するか、メニューバーの **Threads Analytics** → **Check for Updates…** を選択し、**Install Update** を選択します。App は新しいバージョンをダウンロードし、このプロジェクトによる署名を確認してから自身を置き換え、再起動します。App が自身を置き換えられるよう、「アプリケーション」など書き込み可能なフォルダに置いてください。

アップデートが完了しない場合や、通知に「インストール」ではなく「ダウンロード」が表示される場合（0.1.0 のベータ版など、アプリ内アップデートに対応していないバージョン）は、手動でアップデートします。

1. 更新の通知または「設定」→「このアプリについて」で「ダウンロード」を選択すると、ブラウザで最新版の DMG（1.1.0 以前のリリースでは ZIP）がダウンロードされます。[GitHub Releases](https://github.com/ridemountainpig/threads-analytics/releases) から直接ダウンロードすることもできます。
2. Threads Analytics を終了します。
3. DMG を開き、新しい App を「アプリケーション」へドラッグして、既存の App を置き換えます。

App をアップデートしても、同期済みのデータは削除されません。

## データの保存場所とアンインストール

デスクトップ版のデータベースと暗号化キーは、次の場所に保存されます。

```text
~/Library/Application Support/Threads Analytics/
```

App をアンインストールするには、Threads Analytics を終了し、「アプリケーション」内の App をゴミ箱へ移動します。

アカウント設定とすべての同期済みデータも完全に削除する場合は、Finder で「移動」→「フォルダへ移動」を選択し、上記のパスを入力して、`Threads Analytics` フォルダをゴミ箱へ移動します。この操作は取り消せません。

## よくある質問

### ダウンロードできる macOS DMG が見つからない

そのリリースにはデスクトップ版が含まれていないか、DMG 提供前（1.1.0 以前）のリリースの可能性があります。後者の場合は `macos-arm64.zip` をダウンロードしてください。Release の Assets を確認し、GitHub が自動生成する `Source code` ZIP はダウンロードしないでください。

### Intel Mac で使用できますか？

現在は使用できません。macOS Release は Apple Silicon のみに対応しています。

### アップデート後に再同期する必要がありますか？

通常は必要ありません。デスクトップデータは App 本体とは別に保存されるため、「アプリケーション」内の App を置き換えてもローカルデータベースは削除されません。
