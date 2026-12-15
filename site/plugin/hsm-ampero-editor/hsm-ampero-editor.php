<?php
/**
 * Plugin Name: HSM Studio - Ampero Mini Editor
 * Description: Serves the Ampero Mini editor at /hsm-editor/app/ (runs in the visitor's browser), offers the desktop app for download, and styles the page at /hsm-editor/.
 * Version: 1.1.0
 * Author: HSM Studio
 * License: HSM Studio Non-Commercial License (see LICENSE.txt)
 */

defined( 'ABSPATH' ) || exit;

define( 'HSM_EDITOR_VERSION', '1.1.0' );
define( 'HSM_EDITOR_URL', plugin_dir_url( __FILE__ ) );

/*
 * The editor itself is a whole page of its own at /hsm-editor/app/: it is sent as it is, without
 * the theme, so it loads no third party scripts or fonts and sets no cookies. The page at
 * /hsm-editor/ is an ordinary WordPress page (text, screenshots and downloads).
 */
add_action( 'init', function () {
	$uri  = isset( $_SERVER['REQUEST_URI'] ) ? wp_unslash( $_SERVER['REQUEST_URI'] ) : '';
	$path = (string) wp_parse_url( $uri, PHP_URL_PATH );
	$root = rtrim( (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ), '/' );
	if ( $path !== $root . '/hsm-editor/app' && $path !== $root . '/hsm-editor/app/' ) {
		return;
	}
	if ( '/' !== substr( $path, -1 ) ) {
		wp_safe_redirect( home_url( '/hsm-editor/app/' ), 301 );
		exit;
	}
	$page = file_get_contents( plugin_dir_path( __FILE__ ) . 'app/index.html' );
	if ( false === $page ) {
		return;
	}
	/* The page's own files live in the plugin's folder. */
	$files = esc_url( plugins_url( 'app/', __FILE__ ) );
	$page  = preg_replace( '#\b(src|href)="(?![a-z]+:|/|\#)([^"]+)"#', '$1="' . $files . '$2"', $page );
	header( 'Content-Type: text/html; charset=utf-8' );
	header( 'Cache-Control: no-cache' );
	header( 'X-Content-Type-Options: nosniff' );
	echo $page; // phpcs:ignore WordPress.Security.EscapeOutput -- the plugin's own file.
	exit;
}, 1 );

/* True on the page that describes the editor (slug hsm-editor). */
function hsm_editor_is_page() {
	return is_singular( 'page' ) && is_page( 'hsm-editor' );
}

add_action( 'wp_enqueue_scripts', function () {
	if ( hsm_editor_is_page() ) {
		wp_enqueue_style( 'hsm-ampero-editor-page', HSM_EDITOR_URL . 'assets/page.css', array(), HSM_EDITOR_VERSION );
	}
}, 20 );

add_filter( 'body_class', function ( $classes ) {
	if ( hsm_editor_is_page() ) {
		$classes[] = 'hsm-studio-page';
	}
	return $classes;
} );
