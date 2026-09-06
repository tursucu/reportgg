//! report.gg public GraphQL istemcisi (championDetail aktarım sözleşmesi).

pub mod jar;
pub mod model;

use std::sync::Arc;

use serde::Deserialize;
use serde_json::{json, Value};

pub use jar::PersistentJar;
pub use model::*;

/// Masaüstünün ihtiyacı olan TEK sorgu. Alanlar backend şemasıyla birebir.
pub const CHAMPION_DETAIL_QUERY: &str = r#"query DesktopBuild(
  $champ:String!, $queue:Int!, $tier:String!, $region:String!, $role:String, $patch:String
){
  championDetail(champion:$champ, queue:$queue, tier:$tier, region:$region, role:$role, patch:$patch){
    champion patch tier totalMatches
    runePages{ primaryStyle primary subStyle secondary games wins }
    statShards{ offense flex defense games wins }
    spells{ spell1 spell2 games wins }
    starterItems{ itemId games wins }
    buildOrders{ items games wins }
    builds{ items games wins }
    itemSlots{ slot itemId games wins }
    matchups{ opponent role games wins }
  }
}"#;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("report.gg API'ye ulaşılamadı: {0}")]
    Transport(#[from] reqwest::Error),
    #[error("report.gg API hatası: {0}")]
    Graphql(String),
    #[error("report.gg API gövdesi çözülemedi: {0}")]
    Decode(#[from] serde_json::Error),
}

#[derive(Deserialize)]
struct GqlEnvelope<T> {
    data: Option<T>,
    #[serde(default)]
    errors: Vec<GqlError>,
}

#[derive(Deserialize)]
struct GqlError {
    message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChampionDetailData {
    champion_detail: ChampionDetail,
}

#[derive(Clone)]
pub struct ApiClient {
    http: reqwest::Client,
    url: String,
    jar: Arc<PersistentJar>,
}

impl ApiClient {
    /// Çerezsiz istemci (champ-select gibi oturum gerektirmeyen yollar/testler).
    pub fn new(url: impl Into<String>) -> Self {
        Self::with_jar(url, Arc::new(PersistentJar::ephemeral()))
    }

    /// Oturumlu istemci: çerez kavanozu diskte yaşar, uygulama kapansa da
    /// oturum durur (bkz. `jar` modülünün başlığı).
    pub fn with_jar(url: impl Into<String>, jar: Arc<PersistentJar>) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(20))
                .user_agent(concat!("reportgg-desktop/", env!("CARGO_PKG_VERSION")))
                .cookie_provider(jar.clone())
                .build()
                .unwrap_or_default(),
            url: url.into(),
            jar,
        }
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn jar(&self) -> &Arc<PersistentJar> {
        &self.jar
    }

    /// Genel GraphQL geçidi — arayüz ekranlarının TEK ağ kapısı.
    ///
    /// Sorgu gövdeleri arayüzde (`src/lib/ops.ts`) yaşar; burası yalnız
    /// taşıyıcıdır: çerez, zaman aşımı, hata normalizasyonu. Tipli hatalar
    /// (AuthError/PlayerError) `data` içinde döner, `Err` DEĞİLDİR —
    /// yalnız taşıma ve şema hataları `Err`.
    pub async fn query(&self, query: &str, variables: Value) -> Result<Value, ApiError> {
        let body = json!({ "query": query, "variables": variables });
        let res = self.http.post(&self.url).json(&body).send().await?;
        let status = res.status();
        let text = res.text().await?;
        // 422 = şema doğrulama hatası; gövdedeki mesaj status'tan daha faydalı.
        let env: GqlEnvelope<Value> = match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(e) => {
                return Err(if status.is_success() {
                    ApiError::Decode(e)
                } else {
                    ApiError::Graphql(format!("HTTP {status}: {}", first_chars(&text, 300)))
                })
            }
        };
        if !env.errors.is_empty() {
            return Err(ApiError::Graphql(
                env.errors
                    .into_iter()
                    .map(|e| e.message)
                    .collect::<Vec<_>>()
                    .join("; "),
            ));
        }
        env.data.ok_or_else(|| ApiError::Graphql("boş data".into()))
    }

    pub async fn champion_detail(
        &self,
        champion: &str,
        queue: i64,
        tier: &str,
        region: &str,
        role: Option<&str>,
    ) -> Result<ChampionDetail, ApiError> {
        let body = json!({
            "query": CHAMPION_DETAIL_QUERY,
            "variables": {
                "champ": champion,
                "queue": queue,
                "tier": tier,
                "region": region,
                "role": role,
                "patch": serde_json::Value::Null,
            }
        });
        let res = self.http.post(&self.url).json(&body).send().await?;
        let status = res.status();
        let text = res.text().await?;
        if !status.is_success() {
            return Err(ApiError::Graphql(format!("HTTP {status}: {}", first_chars(&text, 300))));
        }
        let env: GqlEnvelope<ChampionDetailData> = serde_json::from_str(&text)?;
        if !env.errors.is_empty() {
            return Err(ApiError::Graphql(
                env.errors
                    .into_iter()
                    .map(|e| e.message)
                    .collect::<Vec<_>>()
                    .join("; "),
            ));
        }
        env.data
            .map(|d| d.champion_detail)
            .ok_or_else(|| ApiError::Graphql("boş data".into()))
    }
}

fn first_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
