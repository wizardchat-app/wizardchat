package org.wizardchat.android.ui.login

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.ResultMetadataType
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.linkDevice
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.QrLoginControl
import org.wizardchat.core.QrLoginStatus
import org.wizardchat.core.WizardError
import org.wizardchat.tokens.WZ

private enum class QrMode { Scan, Show }

private typealias QrWork = suspend (scanned: ByteArray?, control: QrLoginControl, listener: (QrLoginStatus) -> Unit) -> Unit

@Composable
fun QrSignInSheet(server: String, onDismiss: () -> Unit) {
    val session = LocalSession.current
    var mode by remember { mutableStateOf<QrMode?>(null) }
    QrSheet(title = "", onDismiss = onDismiss) {
        val current = mode
        if (current == null) {
            QrSignInIntro { mode = QrMode.Scan }
        } else {
            key(current) {
                QrAttempt(
                    mode = current,
                    showSteps = listOf("auth.qr.signInStep1", "auth.qr.signInStep2", "auth.qr.signInStep3"),
                    doneText = null,
                    switchMode = { mode = if (current == QrMode.Scan) QrMode.Show else QrMode.Scan },
                    onClose = onDismiss,
                ) { scanned, control, listener -> session.loginWithQr(server, scanned, control, listener) }
            }
        }
    }
}

@Composable
fun LinkDeviceSheet(onDismiss: () -> Unit) {
    val session = LocalSession.current
    var mode by remember { mutableStateOf(QrMode.Scan) }
    QrSheet(title = tr("auth.qr.linkTitle"), onDismiss = onDismiss) {
        key(mode) {
            QrAttempt(
                mode = mode,
                showSteps = listOf("auth.qr.linkStep1", "auth.qr.linkStep2", "auth.qr.linkStep3"),
                doneText = tr("auth.qr.linkDone"),
                switchMode = { mode = if (mode == QrMode.Scan) QrMode.Show else QrMode.Scan },
                onClose = onDismiss,
            ) { scanned, control, listener -> session.linkDevice(scanned, control, listener) }
        }
    }
}

@Composable
private fun QrSheet(title: String, onDismiss: () -> Unit, content: @Composable () -> Unit) {
    WizardSheet(onDismiss, theme.bgSecondary) {
        Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f)) {
            SheetTopBar(title, leading = { CloseButton(onDismiss) }, color = theme.bgSecondary)
            Box(Modifier.weight(1f).fillMaxWidth()) { content() }
        }
    }
}

@Composable
private fun QrSignInIntro(onReady: () -> Unit) {
    val steps = listOf("auth.qr.signInStep1", "auth.qr.scanStep2", "auth.qr.scanStep3", "auth.qr.scanStep4")
    Column(Modifier.fillMaxSize().padding(WZ.Space.space7).navigationBarsPadding()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space6),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            QrHeader("devices", tr("auth.qr.scanIntroTitle"), tr("auth.qr.scanIntroNote"))
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(theme.bgPrimary, RoundedCornerShape(WZ.Radius.xl))
                    .padding(WZ.Space.space6),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            ) {
                steps.forEachIndexed { index, step ->
                    Row(horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(WZ.SizeControl.sm).background(theme.fill, CircleShape), contentAlignment = Alignment.Center) {
                            Text("${index + 1}", style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textMuted)
                        }
                        Text(tr(step), Modifier.weight(1f), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
                    }
                }
            }
        }
        PrimaryButton(tr("auth.qr.readyToScan"), onReady, Modifier.padding(top = WZ.Space.space6))
    }
}

@Composable
private fun QrHeader(icon: String, title: String, note: String? = null) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
        Box(
            Modifier.size(WZ.SizeAvatar.lg).background(theme.fill, RoundedCornerShape(WZ.Radius.lg)),
            contentAlignment = Alignment.Center,
        ) { PhIcon(icon, size = WZ.SizeIcon.xl, tint = theme.textPrimary) }
        Text(title, style = wizardFont(WZ.FontSize.xl, FontWeight.Bold), color = theme.textPrimary, textAlign = TextAlign.Center)
        if (note != null) Text(note, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
    }
}

@Composable
private fun QrAttempt(
    mode: QrMode,
    showSteps: List<String>,
    doneText: String?,
    switchMode: () -> Unit,
    onClose: () -> Unit,
    work: QrWork,
) {
    val scope = rememberCoroutineScope()
    val flow = remember { QrFlow(scope) }
    var scanned by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { if (mode == QrMode.Show) flow.start { control, listener -> work(null, control, listener) } }
    DisposableEffect(Unit) { onDispose { flow.cancel() } }

    if (mode == QrMode.Scan && !scanned) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(WZ.Space.space7).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space7),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            QrHeader("camera", tr("auth.qr.scanTitle"))
            QrScanner { bytes ->
                scanned = true
                scope.launch { flow.start { control, listener -> work(bytes, control, listener) } }
            }
            SecondaryButton(tr("auth.qr.showQrInstead"), switchMode)
        }
    } else {
        Column(Modifier.fillMaxSize().navigationBarsPadding()) {
            Box(Modifier.weight(1f)) { QrFlowContent(flow, showSteps, doneText, onClose) }
            if (flow.step is QrFlow.Step.ShowQr) {
                SecondaryButton(tr("auth.qr.scanQrInstead"), switchMode, Modifier.padding(WZ.Space.space7))
            }
        }
    }
}

private class QrFlow(private val scope: CoroutineScope) {
    sealed interface Step {
        data object Starting : Step
        data object Finishing : Step
        data object Done : Step
        class ShowQr(val image: ImageBitmap) : Step
        data object EnterCode : Step
        data class ShowCode(val check: String?, val approval: String?) : Step
        data class Approve(val url: String) : Step
        data class Failed(val message: String) : Step
    }

    var step by mutableStateOf<Step>(Step.Starting)
    var code by mutableStateOf("")
    var codeError by mutableStateOf(false)
    private var checkCode: String? = null
    private var control: QrLoginControl? = null
    private var cancelled = false

    suspend fun start(work: suspend (QrLoginControl, (QrLoginStatus) -> Unit) -> Unit) {
        try {
            val control = QrLoginControl.create()
            this.control = control
            work(control) { status -> scope.launch(Dispatchers.Main) { update(status) } }
            if (!cancelled) step = Step.Done
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (!cancelled) step = Step.Failed(qrFailureMessage(error))
        }
    }

    private fun update(status: QrLoginStatus) {
        if (cancelled) return
        when (status) {
            QrLoginStatus.Starting -> step = Step.Starting
            is QrLoginStatus.ShowQr -> qrImage(status.data)?.let { step = Step.ShowQr(it) }
            QrLoginStatus.EnterCheckCode -> step = Step.EnterCode
            is QrLoginStatus.ShowCheckCode -> {
                checkCode = "%02d".format(status.code)
                step = Step.ShowCode(checkCode, null)
            }
            is QrLoginStatus.WaitingForApproval -> step = Step.ShowCode(checkCode, status.user_code?.ifEmpty { null })
            is QrLoginStatus.ApproveInBrowser -> {
                step = Step.Approve(status.url)
                scope.launch {
                    try {
                        control?.confirm()
                    } catch (error: Exception) {
                        step = Step.Failed(qrFailureMessage(error))
                    }
                }
            }
            QrLoginStatus.SyncingSecrets -> step = Step.Finishing
            QrLoginStatus.Done -> step = Step.Done
        }
    }

    fun sendCode() {
        val number = code.trim().takeIf { it.length == 2 }?.toLongOrNull()
        if (number == null) {
            codeError = true
            return
        }
        step = Step.Finishing
        scope.launch {
            try {
                control?.sendCheckCode(number)
            } catch (error: Exception) {
                step = Step.Failed(qrFailureMessage(error))
            }
        }
    }

    fun cancel() {
        if (cancelled) return
        cancelled = true
        val control = control ?: return
        CoroutineScope(Dispatchers.Default).launch { withContext(NonCancellable) { runCatching { control.cancel() } } }
    }
}

@Composable
private fun QrFlowContent(flow: QrFlow, qrSteps: List<String>, doneText: String?, onClose: () -> Unit) {
    val uriHandler = LocalUriHandler.current
    val body = wizardFont(WZ.FontSize.md)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(WZ.Space.space7),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space6),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        when (val step = flow.step) {
            QrFlow.Step.Starting, QrFlow.Step.Finishing -> Spinner()
            is QrFlow.Step.ShowQr -> {
                val label = tr("auth.qr.qrLabel")
                Image(
                    step.image,
                    contentDescription = null,
                    modifier = Modifier
                        .widthIn(max = WZ.Size.sidebar)
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .background(Color.White, RoundedCornerShape(WZ.Radius.lg))
                        .padding(WZ.Space.space4)
                        .semantics { contentDescription = label },
                    filterQuality = FilterQuality.None,
                )
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                    qrSteps.forEachIndexed { index, key -> Text("${index + 1}. ${tr(key)}", style = body, color = theme.textPrimary) }
                }
            }
            QrFlow.Step.EnterCode -> {
                Text(tr("auth.qr.enterCode"), style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                WizardTextField(
                    flow.code,
                    { value ->
                        flow.code = value.filter(Char::isDigit).take(2)
                        flow.codeError = false
                    },
                    "",
                    Modifier.widthIn(max = WZ.SizeAvatar.xl * 2),
                    keyboardType = KeyboardType.Number,
                    onSubmit = { flow.sendCode() },
                )
                if (flow.codeError) Text(tr("auth.qr.codeMismatch"), style = wizardFont(WZ.FontSize.sm), color = theme.error, textAlign = TextAlign.Center)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                    SecondaryButton(tr("common.decline"), {
                        flow.cancel()
                        onClose()
                    }, Modifier.weight(1f))
                    PrimaryButton(tr("common.continue"), { flow.sendCode() }, Modifier.weight(1f), enabled = flow.code.length == 2)
                }
            }
            is QrFlow.Step.ShowCode -> {
                step.check?.let {
                    Text(tr("auth.qr.showCode"), style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                    Text(it, style = wizardFont(WZ.FontSize.display, FontWeight.Bold), color = theme.accent)
                }
                step.approval?.let {
                    Text(tr("auth.qr.showApprovalCode"), style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                    SelectionContainer {
                        Text(it, style = wizardFont(WZ.FontSize.display, FontWeight.Bold).copy(fontFamily = FontFamily.Monospace), color = theme.accent)
                    }
                }
                Text(tr("auth.qr.waitingForApproval"), style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                Spinner()
            }
            is QrFlow.Step.Approve -> {
                LaunchedEffect(step.url) { runCatching { uriHandler.openUri(step.url) } }
                Text(tr("auth.qr.approveInBrowser"), style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                Spinner()
                SecondaryButton(tr("auth.qr.openApproval"), { runCatching { uriHandler.openUri(step.url) } })
            }
            QrFlow.Step.Done -> if (doneText != null) {
                PhIcon("check-circle", PhWeight.fill, size = WZ.SizeIcon.xxl, tint = theme.success)
                Text(doneText, style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                PrimaryButton(tr("common.close"), onClose)
            } else {
                Spinner()
            }
            is QrFlow.Step.Failed -> {
                PhIcon("x-circle", size = WZ.SizeIcon.xxl, tint = theme.error)
                Text(step.message, style = body, color = theme.textPrimary, textAlign = TextAlign.Center)
                SecondaryButton(tr("common.close"), onClose)
            }
        }
    }
}

@Composable
private fun QrScanner(onScanned: (ByteArray) -> Unit) {
    val context = LocalContext.current
    var permission by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    var denied by remember { mutableStateOf(false) }
    val request = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        permission = granted
        denied = !granted
    }
    LaunchedEffect(Unit) { if (!permission) request.launch(Manifest.permission.CAMERA) }

    Box(
        Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(WZ.Radius.xl)).background(Color.Black),
        contentAlignment = Alignment.Center,
    ) {
        when {
            permission -> {
                CameraPreview(onScanned)
                ScanFrame(Modifier.fillMaxSize().padding(WZ.Space.space7))
            }
            denied -> Text(
                tr("auth.qr.cameraDenied"),
                Modifier.padding(WZ.Space.space7),
                style = wizardFont(WZ.FontSize.md),
                color = Color.White,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun CameraPreview(onScanned: (ByteArray) -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val previewView = remember { PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER } }
    DisposableEffect(lifecycleOwner) {
        val executor = Executors.newSingleThreadExecutor()
        val found = AtomicBoolean(false)
        val reader = MultiFormatReader().apply { setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE))) }
        val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
        analysis.setAnalyzer(executor) { image ->
            try {
                if (!found.get()) {
                    val plane = image.planes[0]
                    val data = ByteArray(plane.buffer.remaining()).also { plane.buffer.get(it) }
                    val source = PlanarYUVLuminanceSource(data, plane.rowStride, image.height, 0, 0, image.width, image.height, false)
                    val result = reader.decodeWithState(BinaryBitmap(HybridBinarizer(source)))
                    val segments = (result.resultMetadata?.get(ResultMetadataType.BYTE_SEGMENTS) as? List<*>)?.filterIsInstance<ByteArray>()
                    val bytes = segments?.takeIf { it.isNotEmpty() }?.reduce { a, b -> a + b } ?: result.text.toByteArray(Charsets.ISO_8859_1)
                    if (found.compareAndSet(false, true)) ContextCompat.getMainExecutor(context).execute { onScanned(bytes) }
                }
            } catch (_: ReaderException) {
            } finally {
                reader.reset()
                image.close()
            }
        }
        val providerFuture = ProcessCameraProvider.getInstance(context)
        providerFuture.addListener({
            val provider = providerFuture.get()
            val preview = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
            val selector = if (provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
            runCatching {
                provider.unbindAll()
                provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
            }
        }, ContextCompat.getMainExecutor(context))
        onDispose {
            if (providerFuture.isDone) runCatching { providerFuture.get().unbindAll() }
            analysis.clearAnalyzer()
            executor.shutdown()
        }
    }
    AndroidView({ previewView }, Modifier.fillMaxSize())
}

@Composable
private fun ScanFrame(modifier: Modifier) {
    Canvas(modifier) {
        val arm = size.minDimension * 0.18f
        val stroke = WZ.Space.space2.toPx()
        val corners = listOf(
            Offset(0f, 0f) to Offset(1f, 1f),
            Offset(size.width, 0f) to Offset(-1f, 1f),
            Offset(0f, size.height) to Offset(1f, -1f),
            Offset(size.width, size.height) to Offset(-1f, -1f),
        )
        corners.forEach { (corner, direction) ->
            drawLine(Color.White, corner, Offset(corner.x, corner.y + direction.y * arm), stroke, StrokeCap.Round)
            drawLine(Color.White, corner, Offset(corner.x + direction.x * arm, corner.y), stroke, StrokeCap.Round)
        }
    }
}

private fun qrImage(base64: String): ImageBitmap? = runCatching {
    val bytes = Base64.decode(base64, Base64.DEFAULT)
    val matrix = QRCodeWriter().encode(
        String(bytes, Charsets.ISO_8859_1),
        BarcodeFormat.QR_CODE,
        0,
        0,
        mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.L, EncodeHintType.MARGIN to 0),
    )
    val pixels = IntArray(matrix.width * matrix.height) { index ->
        if (matrix.get(index % matrix.width, index / matrix.width)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
    }
    Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.ARGB_8888).asImageBitmap()
}.getOrNull()

private fun qrFailureMessage(error: Throwable): String {
    val message = ((error as? WizardError)?.message ?: error.message ?: "").lowercase()
    val key = when {
        Regex("check.?code").containsMatchIn(message) -> "auth.qr.codeMismatch"
        Regex("cancel|declin|denied").containsMatchIn(message) -> "auth.qr.failCancelled"
        Regex("expire|timeout|timed out").containsMatchIn(message) -> "auth.qr.failExpired"
        Regex("insecure|secure channel").containsMatchIn(message) -> "auth.qr.failInsecure"
        Regex("unsupported|not supported|rendezvous|oauth|404").containsMatchIn(message) -> "auth.qr.failUnsupported"
        "already" in message -> "auth.qr.failAlreadySignedIn"
        else -> "auth.qr.failGeneric"
    }
    return L10n.format(key)
}
