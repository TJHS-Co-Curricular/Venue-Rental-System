/**
 * Config.gs —— 版本号、程序名（线上叫 Config.gs，跟 Code.gs 共享全局作用域）
 *
 * 版本号只有这一个来源（全局规范 30-version-changelog.md）：push.js 会改 APP_VERSION / APP_DATE，
 * 网页页脚、缓存钥匙都读这里，不准别处写死。
 */

/** 系统版本：不要手改，用 node push.js 发布 */
var APP_VERSION = '1.13.0';
var APP_DATE = '2027-01-01';
/** 中文程序名：网页页脚用 */
var APP_NAME = '场地借用系统';
