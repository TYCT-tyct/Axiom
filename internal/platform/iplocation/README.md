# iplocation

把 IP 地址解析成地名（城市，其次省，其次国家），数据在节点本机的一个文件里：地址不发给任何查询服务。用途是控制台已登录设备列表和新地点登录邮件（[accounts 的「用户提醒与站内公告」](../../../docs/domains/user-notifications.md#用户提醒与站内公告)）。选哪个数据库、为什么，写在[accounts 的「决策与理由」](../../../docs/domains/accounts.md#决策与理由)。

## 公开接口

- `ReadConfig(env)`、`Open(cfg)`：读 `AXIOM_IP_LOCATION_DB`，打开文件。变量没设或为空返回一个什么都查不到的 `Resolver`，节点照常启动。
- `Resolver.Lookup(addr)`、`Resolver.LookupNetwork(text)`：返回 `Place`。`LookupNetwork` 收 `203.0.113.0/24` 这样的网段或单个地址（提醒里存的是网段），用网段的首个地址。
- `Place.Label(lang)`：`zh` 开头给中文，其余给英文；没有地名给「未知」/`Unknown`。`Place.Known()` 告诉有没有地名。
- `Resolver.Attribution()`：数据库许可要求展示的署名，按文件元数据里的类型（`GeoLite2-*`、`DBIP-*`）给出，其他为空。
- `iplocationtest`：测试用的最小 MaxMind 库写入器，测试不需要二进制样本。

`Resolver` 可并发使用；nil 和未配置的等价，所有方法都能调。

## 不变量

- **不外发**：查询只读本机文件。任何一处想把地址发给第三方查询，都违背这个包存在的理由。
- **启动时失败**：配了路径却打不开（不存在、读不了、不是 MaxMind 库，下载被截断也是这一种）拒绝启动，错误只含变量名和原因，不含路径。没配则全部「未知」。
- **读取时解析，不存地名**：会话和提醒只存地址或网段；地名在读取时按当前库算，换库后旧记录跟着变。
- **查不到就是未知**：私网、回环、链路本地、未指定地址不查库；库里没有的地址、解不出的记录都是未知，一个看不到的地名不能让列表或邮件失败。
- **中文标签只用中文名**：库里缺中文名（DB-IP Lite 的城市和省只有英文名）时，整条中文标签退回英文，不拼出「美国Mountain View」。
- **中国大陆只写城市，其余加国家**：`CN` 的结果只写城市（没有城市写省，再没有写国家）；其他国家写「城市, 国家」（中文「国家城市」），城市与国家同名只写一个。香港、澳门、台湾按库里的国家码算，所以会带上国家名。

## 数据库

文件是 MaxMind DB 格式的城市库，读取用 `github.com/oschwald/maxminddb-golang/v2`（ISC，内存映射）。接受 GeoLite2-City 和 DB-IP City Lite，其他同格式的库只要有 `country`、`subdivisions`、`city` 的 `names`（`en`、`zh-CN`）也行。

| | GeoLite2-City（推荐） | DB-IP City Lite |
|---|---|---|
| 中文城市名 | 有（`zh-CN`，实测杭州、深圳等有） | 没有：城市和省只有英文，国家有中文 |
| 获取 | 免费 MaxMind 账号加许可密钥 | 无需账号 |
| 许可与署名 | MaxMind GeoLite2 最终用户许可协议：要求署名，不得再分发数据 | CC BY 4.0：要求署名 DB-IP.com |
| 大小 | 约 50–70 MB | 解压后 121 MB（压缩 60 MB） |
| 更新 | 每周两次 | 每月初 |

数据不入库（大文件）。署名由控制台设备列表下方显示，文字是 `Attribution()` 给的；用了别的库就不会显示，需要时在这里加类型。

## 部署与更新

1. 在 `deploy/.env` 设 `AXIOM_IP_LOCATION_DB=/ip-location/city.mmdb`（核心节点读；compose 把 `ip_location` 卷只读挂在 `/ip-location`）。
2. 填充卷：`MAXMIND_ACCOUNT_ID=… MAXMIND_LICENSE_KEY=… scripts/ops/fetch-ip-location.sh "$(docker volume inspect -f '{{.Mountpoint}}' <项目名>_ip_location)"`（需要 root）；没有 MaxMind 账号时加参数 `dbip`。脚本下载到临时文件、检查是 MaxMind 格式、再原子替换 `city.mmdb`。
3. 重启核心节点读取新文件；已在跑的节点映射着旧文件的旧 inode，继续读旧数据直到重启。

更新是人工的、按月或按周：地名偏旧只会让提醒里的城市不准，不影响登录和计费，所以没有做成定时任务和热加载（做成要多一个后台任务和一套换库时的并发处理）。

## 准确度

IP 归属地是估计：城市级对移动网络、企业出口和 VPN 常常不对，对国内运营商出口尤其。控制台只把它当提示，写的是「位置」而不是「所在」；是否新地点仍按网段（IPv4 /24、IPv6 /48）判，不依赖它。
