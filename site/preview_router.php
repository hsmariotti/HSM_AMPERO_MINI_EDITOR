<?php
/**
 * Development only: stands in for WordPress so the plugin can be tried on this computer.
 *
 *   php -S 127.0.0.1:8139 preview_router.php
 *
 * It serves the plugin as unpacked from dist/hsm-ampero-editor.zip into dist/preview/.
 */

$plugins = dirname( __DIR__ ) . '/dist/preview';
$path    = parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH );

if ( 0 === strpos( $path, '/wp-content/plugins/' ) ) {
	$file = realpath( $plugins . '/' . substr( $path, strlen( '/wp-content/plugins/' ) ) );
	if ( ! $file || 0 !== strpos( $file, realpath( $plugins ) . '/' ) || ! is_file( $file ) || '.php' === substr( $file, -4 ) ) {
		http_response_code( 404 );
		return true;
	}
	$types = array( 'js' => 'text/javascript', 'css' => 'text/css', 'json' => 'application/json', 'jpg' => 'image/jpeg',
		'png' => 'image/png', 'webp' => 'image/webp', 'woff2' => 'font/woff2', 'zip' => 'application/zip', 'wasm' => 'application/wasm' );
	$type = pathinfo( $file, PATHINFO_EXTENSION );
	header( 'Content-Type: ' . ( isset( $types[ $type ] ) ? $types[ $type ] : 'application/octet-stream' ) );
	readfile( $file );
	return true;
}

define( 'ABSPATH', __DIR__ . '/' );
$hooks = array();
function add_action( $name, $call, $priority = 10 ) { global $hooks; $hooks[ $name ][] = $call; }
function wp_unslash( $value ) { return $value; }
function wp_parse_url( $url, $part ) { return parse_url( $url, $part ); }
function home_url( $path = '' ) { return 'http://' . $_SERVER['HTTP_HOST'] . $path; }
function wp_safe_redirect( $to, $status ) { header( 'Location: ' . $to, true, $status ); }
function plugin_dir_path( $file ) { return dirname( $file ) . '/'; }
function plugins_url( $path, $file ) { return home_url( '/wp-content/plugins/' . basename( dirname( $file ) ) . '/' . $path ); }
function esc_url( $url ) { return htmlspecialchars( $url, ENT_QUOTES ); }
function plugin_dir_url( $file ) { return home_url( '/wp-content/plugins/' . basename( dirname( $file ) ) . '/' ); }
function add_filter( $name, $call, $priority = 10 ) {}
function is_singular( $type = '' ) { return false; }
function is_page( $page = '' ) { return false; }
function wp_enqueue_style() {}

require $plugins . '/hsm-ampero-editor/hsm-ampero-editor.php';
foreach ( $hooks['init'] as $call ) {
	$call();
}
http_response_code( 404 );
echo 'Not a page of the plugin';
