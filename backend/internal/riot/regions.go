package riot

import "strings"

// Platform routing values (Summoner-V4, League-V4, Spectator-V5).
var platformHosts = map[string]string{
	"tr":   "tr1",
	"tr1":  "tr1",
	"euw":  "euw1",
	"euw1": "euw1",
	"eune": "eun1",
	"eun1": "eun1",
	"na":   "na1",
	"na1":  "na1",
	"kr":   "kr",
	"jp":   "jp1",
	"jp1":  "jp1",
	"br":   "br1",
	"br1":  "br1",
	"lan":  "la1",
	"la1":  "la1",
	"las":  "la2",
	"la2":  "la2",
	"oce":  "oc1",
	"oc1":  "oc1",
	"ru":   "ru",
	"me":   "me1",
	"me1":  "me1",
	"sea":  "sg2",
	"sg2":  "sg2",
	"tw":   "tw2",
	"tw2":  "tw2",
	"vn":   "vn2",
	"vn2":  "vn2",
}

// Pretty, platform id'sini kullanıcıya dönük kısa koda çevirir (URL/API
// çıkışları: euw1→euw, la1→lan...). Girişte Platform() iki biçimi de kabul
// eder; ÇIKIŞTA hep pretty dönülür — frontend URL'leri ve sitemap buna göre.
var platformPretty = map[string]string{
	"tr1": "tr", "euw1": "euw", "eun1": "eune", "na1": "na", "kr": "kr",
	"jp1": "jp", "br1": "br", "la1": "lan", "la2": "las", "oc1": "oce",
	"ru": "ru", "me1": "me", "sg2": "sea", "tw2": "tw", "vn2": "vn",
}

func Pretty(platform string) string {
	if p, ok := platformPretty[strings.ToLower(platform)]; ok {
		return p
	}
	return strings.ToLower(platform)
}

// Regional routing values (Account-V1, Match-V5).
var platformToRegional = map[string]string{
	"tr1": "europe", "euw1": "europe", "eun1": "europe", "ru": "europe", "me1": "europe",
	"na1": "americas", "br1": "americas", "la1": "americas", "la2": "americas",
	"kr": "asia", "jp1": "asia",
	"oc1": "sea", "sg2": "sea", "tw2": "sea", "vn2": "sea",
}

// Platform normalizes a user-supplied region ("TR", "euw", "kr") to Riot's
// platform routing value ("tr1", "euw1", "kr"). Returns "" if unknown.
func Platform(region string) string {
	return platformHosts[strings.ToLower(strings.TrimSpace(region))]
}

// Regional maps a platform routing value to its regional cluster
// ("tr1" → "europe"). Returns "" if unknown.
func Regional(platform string) string {
	return platformToRegional[platform]
}
