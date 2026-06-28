# 坦克大战

一个浏览器版坦克大战小游戏。

## 本机启动

```bash
cd /Users/yechengxu/Documents/work/tanke
python3 -m http.server 18081 --bind 127.0.0.1
```

打开：

```text
http://127.0.0.1:18081/
```

## 分享二维码

游戏右侧点击“分享”，会生成二维码。

注意：如果二维码里的地址是 `127.0.0.1` 或 `localhost`，朋友的手机扫了也打不开，因为那是本机地址。

可选做法：

- 公网分享：把这个目录部署到 GitHub Pages、Netlify、Vercel 或任意静态网站服务，然后在分享弹窗里使用公网 URL。
- 同 Wi-Fi 分享：启动服务时绑定局域网地址，例如 `python3 -m http.server 18081 --bind 0.0.0.0`，然后在分享弹窗里把链接改成 `http://你的电脑局域网IP:18081/`。
# tanke
